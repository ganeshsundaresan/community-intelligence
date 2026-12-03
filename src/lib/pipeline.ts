import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb, type Db } from "@/db";
import {
  aiClassifications,
  auditLogs,
  comments,
  competitorMentions,
  competitors,
  discussions,
  integrationLogs,
  knowledgeDocuments,
  notifications,
  opportunities,
  organisations,
  projects,
  questionClusters,
  questions,
  sourceRuns,
  sources,
} from "@/db/schema";
import {
  analysisSchema,
  analyseDiscussion,
  extractQuestionSentences,
  heuristicAnalysis,
  looksLikeQuestion,
  type AnalysisResult,
} from "./analysis";
import { embedTexts } from "./ai";
import { getConnector } from "./connectors";
import type { NewItem } from "./connectors/types";
import { sha256 } from "./crypto";
import { enqueueJob } from "./jobs";
import { answerFromKnowledgeBase, indexDocument, type KnowledgeSource } from "./rag";
import { sanitizeHttpUrl } from "./urls";
import { cosine } from "./vector";

export function normaliseQuestion(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s?£%]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

export function matchesKeywords(item: Pick<NewItem, "title" | "body">, keywords: string[]): boolean {
  const active = keywords.filter((k) => k.trim().length > 1);
  if (active.length === 0) return true;
  const haystack = `${item.title}\n${item.body}`.toLowerCase();
  return active.some((k) => haystack.includes(k.toLowerCase()));
}

async function logIntegration(
  db: Db,
  args: {
    organisationId: string;
    sourceId?: string | null;
    level?: "info" | "warn" | "error";
    message: string;
    meta?: Record<string, unknown>;
  },
) {
  await db.insert(integrationLogs).values({
    organisationId: args.organisationId,
    sourceId: args.sourceId ?? null,
    level: args.level ?? "info",
    message: args.message.slice(0, 1000),
    meta: args.meta ?? null,
  });
}

export async function processSource(sourceId: string, limit = 40) {
  const db = getDb();
  const rows = await db
    .select({
      source: sources,
      project: projects,
      organisationId: projects.organisationId,
    })
    .from(sources)
    .innerJoin(projects, eq(projects.id, sources.projectId))
    .where(eq(sources.id, sourceId))
    .limit(1);
  const row = rows[0];
  if (!row) return { ok: false, message: "Source not found" };
  const { source, project } = row;

  const runRows = await db
    .insert(sourceRuns)
    .values({ sourceId: source.id, status: "running" })
    .returning({ id: sourceRuns.id });
  const runId = runRows[0].id;

  try {
    const connector = getConnector(source.type);
    const availability = connector.availability();
    if (!availability.available) {
      await db
        .update(sources)
        .set({
          status: availability.status,
          statusDetail: availability.detail,
          lastError: null,
        })
        .where(eq(sources.id, source.id));
      await db
        .update(sourceRuns)
        .set({ status: "skipped", finishedAt: new Date(), error: availability.detail })
        .where(eq(sourceRuns.id, runId));
      await logIntegration(db, {
        organisationId: project.organisationId,
        sourceId: source.id,
        level: "warn",
        message: `${connector.label}: ${availability.detail}`,
      });
      return { ok: false, message: availability.detail, status: availability.status };
    }

    const outcome = await connector.fetch(source, limit);
    if (outcome.status === "error" && outcome.items.length === 0) {
      await db
        .update(sources)
        .set({
          status: outcome.sourceStatus ?? "error",
          statusDetail: outcome.statusDetail ?? outcome.message ?? "Sync failed",
          lastError: outcome.message?.slice(0, 500) ?? "Sync failed",
          lastSyncAt: new Date(),
        })
        .where(eq(sources.id, source.id));
      await db
        .update(sourceRuns)
        .set({ status: "error", finishedAt: new Date(), error: outcome.message ?? "Sync failed" })
        .where(eq(sourceRuns.id, runId));
      await logIntegration(db, {
        organisationId: project.organisationId,
        sourceId: source.id,
        level: "error",
        message: outcome.message ?? "Sync failed",
      });
      return { ok: false, message: outcome.message ?? "Sync failed" };
    }

    // Source keywords are an explicit hard filter; empty means "everything in this source".
    const keywords = source.keywords;
    const filtered = outcome.items.filter((item) => matchesKeywords(item, keywords));

    // Duplicate detection: external IDs on this source, content hashes across the project.
    const externalIds = filtered.map((i) => i.externalId);
    const hashes = filtered.map((i) => sha256(`${i.title}\n${i.body}`));
    const existingExternal = externalIds.length
      ? await db
          .select({ externalId: discussions.externalId })
          .from(discussions)
          .where(and(eq(discussions.sourceId, source.id), inArray(discussions.externalId, externalIds)))
      : [];
    const existingHashes = hashes.length
      ? await db
          .select({ contentHash: discussions.contentHash })
          .from(discussions)
          .where(and(eq(discussions.projectId, project.id), inArray(discussions.contentHash, hashes)))
      : [];
    const seenExternal = new Set(existingExternal.map((r) => r.externalId));
    const seenHashes = new Set(existingHashes.map((r) => r.contentHash));

    const toInsert = filtered.filter((item, i) => {
      const hash = hashes[i];
      if (seenExternal.has(item.externalId) || seenHashes.has(hash)) return false;
      seenExternal.add(item.externalId);
      seenHashes.add(hash);
      return true;
    });

    let insertedIds: string[] = [];
    if (toInsert.length > 0) {
      const inserted = await db
        .insert(discussions)
        .values(
          toInsert.map((item) => ({
            projectId: project.id,
            sourceId: source.id,
            externalId: item.externalId,
            url:
              sanitizeHttpUrl(item.url, sanitizeHttpUrl(source.url) ?? "https://source.invalid/") ??
              "https://source.invalid/",
            title: item.title,
            body: item.body,
            author: item.author ?? null,
            community: item.community ?? null,
            publishedAt: item.publishedAt ?? null,
            contentHash: sha256(`${item.title}\n${item.body}`),
            raw: item.raw ?? null,
          })),
        )
        .onConflictDoNothing()
        .returning({ id: discussions.id, externalId: discussions.externalId });
      insertedIds = inserted.map((r) => r.id);

      // Comments are attached to the freshly inserted discussions.
      const byExternal = new Map(toInsert.map((item) => [item.externalId, item]));
      const commentRows: (typeof comments.$inferInsert)[] = [];
      for (const insert of inserted) {
        const item = byExternal.get(insert.externalId);
        for (const c of item?.comments ?? []) {
          commentRows.push({
            discussionId: insert.id,
            projectId: project.id,
            externalId: c.externalId,
            body: c.body,
            author: c.author ?? null,
            publishedAt: c.publishedAt ?? null,
          });
        }
      }
      if (commentRows.length) {
        for (let i = 0; i < commentRows.length; i += 100) {
          await db.insert(comments).values(commentRows.slice(i, i + 100)).onConflictDoNothing();
        }
      }
      for (const id of insertedIds) {
        await enqueueJob("analyse_discussion", { discussionId: id }, { dedupeKey: `analyse:${id}` });
      }
    }

    await db
      .update(sources)
      .set({
        status: outcome.sourceStatus ?? "connected",
        statusDetail: outcome.statusDetail ?? null,
        lastSyncAt: new Date(),
        lastError: null,
      })
      .where(eq(sources.id, source.id));
    await db
      .update(sourceRuns)
      .set({
        status: "ok",
        itemsFetched: outcome.items.length,
        itemsNew: insertedIds.length,
        finishedAt: new Date(),
      })
      .where(eq(sourceRuns.id, runId));
    await logIntegration(db, {
      organisationId: project.organisationId,
      sourceId: source.id,
      message: `Fetched ${outcome.items.length} items, ${insertedIds.length} new after filters and duplicates.`,
    });
    await db.insert(auditLogs).values({
      organisationId: project.organisationId,
      actorType: "system",
      action: "source.sync",
      entity: "source",
      entityId: source.id,
      meta: { fetched: outcome.items.length, inserted: insertedIds.length },
    });

    // Keep the competitor list current from the threads we just collected.
    try {
      const { discoverCompetitors } = await import("./competitors");
      await discoverCompetitors(project.id);
    } catch (error) {
      console.warn(
        "[competitors] discovery failed:",
        error instanceof Error ? error.message : error,
      );
    }

    return { ok: true, fetched: outcome.items.length, inserted: insertedIds.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown source error";
    await db
      .update(sources)
      .set({ status: "error", lastError: message.slice(0, 500), lastSyncAt: new Date() })
      .where(eq(sources.id, source.id));
    await db
      .update(sourceRuns)
      .set({ status: "error", error: message.slice(0, 500), finishedAt: new Date() })
      .where(eq(sourceRuns.id, runId));
    await logIntegration(db, {
      organisationId: project.organisationId,
      sourceId: source.id,
      level: "error",
      message,
    });
    return { ok: false, message };
  }
}

/* ------------------------------------------------------------------ */
/* Discussion analysis                                                */
/* ------------------------------------------------------------------ */

function priorityFromScore(score: number): "high" | "medium" | "low" {
  return score >= 65 ? "high" : score >= 40 ? "medium" : "low";
}

async function findOrCreateCluster(
  db: Db,
  projectId: string,
  question: string,
  category: string,
  embedding: number[],
): Promise<{ id: string; created: boolean }> {
  const candidates = await db
    .select({
      id: questionClusters.id,
      canonicalQuestion: questionClusters.canonicalQuestion,
      embedding: questionClusters.embedding,
    })
    .from(questionClusters)
    .where(eq(questionClusters.projectId, projectId))
    .limit(500);

  let bestId: string | null = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    if (!candidate.embedding || candidate.embedding.length === 0) continue;
    const score = cosine(embedding, candidate.embedding);
    if (score > bestScore) {
      bestScore = score;
      bestId = candidate.id;
    }
  }
  if (bestId && bestScore >= 0.82) {
    await db
      .update(questionClusters)
      .set({
        count: sql`${questionClusters.count} + 1`,
        lastSeenAt: new Date(),
        trendScore: sql`(${questionClusters.count} + 1)::real`,
      })
      .where(eq(questionClusters.id, bestId));
    return { id: bestId, created: false };
  }
  const inserted = await db
    .insert(questionClusters)
    .values({
      projectId,
      canonicalQuestion: question.slice(0, 500),
      category,
      count: 1,
      lastSeenAt: new Date(),
      trendScore: 1,
      embedding,
    })
    .returning({ id: questionClusters.id });
  return { id: inserted[0].id, created: true };
}

async function createNotification(
  db: Db,
  args: {
    organisationId: string;
    projectId: string;
    type: string;
    title: string;
    body: string;
    link?: string;
    dedupeKey: string;
  },
) {
  const inserted = await db
    .insert(notifications)
    .values({
      organisationId: args.organisationId,
      projectId: args.projectId,
      type: args.type,
      title: args.title.slice(0, 200),
      body: args.body.slice(0, 600),
      link: args.link ?? null,
      dedupeKey: args.dedupeKey,
    })
    .onConflictDoNothing()
    .returning({ id: notifications.id });
  if (inserted.length > 0) {
    await enqueueJob("email_notification", { notificationId: inserted[0].id });
  }
}

export async function processDiscussion(
  discussionId: string,
  options: { forceHeuristic?: boolean } = {},
) {
  const db = getDb();
  const rows = await db
    .select({
      discussion: discussions,
      project: projects,
    })
    .from(discussions)
    .innerJoin(projects, eq(projects.id, discussions.projectId))
    .where(eq(discussions.id, discussionId))
    .limit(1);
  const row = rows[0];
  if (!row) return { ok: false, message: "Discussion not found" };
  const { discussion, project } = row;
  if (discussion.analysedAt) return { ok: true, skipped: true };

  const watchlist = await db
    .select({ id: competitors.id, name: competitors.name, aliases: competitors.aliases })
    .from(competitors)
    .where(eq(competitors.projectId, project.id));

  const input = {
    title: discussion.title,
    body: discussion.body,
    community: discussion.community,
    keywords: project.keywords.length ? project.keywords : [],
    categories: project.categories,
    competitors: watchlist.flatMap((c) => [c.name, ...c.aliases]),
    projectName: project.name,
    industry: project.industry,
  };

  let result: AnalysisResult;
  let engine: "openai" | "heuristic";
  let model: string;
  let fallbackReason: string | undefined;

  if (options.forceHeuristic) {
    result = heuristicAnalysis(input);
    engine = "heuristic";
    model = "local-heuristic-v1";
  } else {
    const outcome = await analyseDiscussion(input);
    result = outcome.result;
    engine = outcome.engine;
    model = outcome.model;
    fallbackReason = outcome.fallbackReason;
  }

  const validated = analysisSchema.parse(result);

  await db
    .update(discussions)
    .set({
      analysedAt: new Date(),
      aiEngine: engine,
      category: validated.category,
      topics: validated.topics,
      sentiment: validated.sentiment,
      sentimentScore: validated.sentimentScore,
      urgency: validated.urgency,
      relevance: validated.relevance,
      purchaseIntent: validated.purchaseIntent,
      opportunityScore: validated.opportunityScore,
      summary: validated.summary,
      recommendedAction: validated.recommendedAction,
      isQuestion: validated.isQuestion,
    })
    .where(eq(discussions.id, discussion.id));

  await db
    .insert(aiClassifications)
    .values({
      projectId: project.id,
      discussionId: discussion.id,
      engine,
      model,
      output: validated as unknown as Record<string, unknown>,
      inputHash: sha256(`${discussion.title}\n${discussion.body}`),
    })
    .onConflictDoNothing();

  if (fallbackReason) {
    await logIntegration(db, {
      organisationId: project.organisationId,
      sourceId: discussion.sourceId,
      level: "warn",
      message: `AI fell back to heuristic analysis: ${fallbackReason}`,
    });
  }

  /* Comments: enrich sentiment + question flag. */
  const discussionComments = await db
    .select()
    .from(comments)
    .where(eq(comments.discussionId, discussion.id));
  for (const comment of discussionComments) {
    const c = heuristicAnalysis({
      title: comment.body,
      body: "",
      keywords: project.keywords,
      categories: project.categories,
      competitors: [],
      projectName: project.name,
      industry: project.industry,
    });
    await db
      .update(comments)
      .set({ sentiment: c.sentiment, isQuestion: c.isQuestion })
      .where(eq(comments.id, comment.id));
  }

  /* Questions from the post and its comments. */
  type PendingQuestion = {
    text: string;
    category: string;
    priority: "high" | "medium" | "low";
    commentId?: string;
  };
  const pending: PendingQuestion[] = [];
  const seen = new Set<string>();
  for (const q of validated.questions) {
    const key = normaliseQuestion(q.text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    pending.push({ text: q.text, category: q.category || validated.category, priority: q.priority });
  }
  if (validated.isQuestion && pending.length === 0) {
    for (const text of extractQuestionSentences(`${discussion.title}. ${discussion.body}`)) {
      const key = normaliseQuestion(text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      pending.push({
        text,
        category: validated.category,
        priority: priorityFromScore(validated.opportunityScore),
      });
    }
  }
  for (const comment of discussionComments) {
    if (!looksLikeQuestion(comment.body)) continue;
    for (const text of extractQuestionSentences(comment.body, 2)) {
      const key = normaliseQuestion(text);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      pending.push({
        text,
        category: validated.category,
        priority: priorityFromScore(validated.opportunityScore),
        commentId: comment.id,
      });
    }
  }
  const capped = pending.slice(0, 5);

  const existingQuestions = capped.length
    ? await db
        .select({ normalised: questions.normalised })
        .from(questions)
        .where(eq(questions.discussionId, discussion.id))
    : [];
  const existingKeys = new Set(existingQuestions.map((q) => q.normalised));
  const newQuestions = capped.filter((q) => !existingKeys.has(normaliseQuestion(q.text))).slice(0, 4);

  if (newQuestions.length > 0) {
    const embeddings = await embedTexts(newQuestions.map((q) => q.text));

    for (let i = 0; i < newQuestions.length; i++) {
      const q = newQuestions[i];
      const embedding = embeddings[i];
      const cluster = await findOrCreateCluster(
        db,
        project.id,
        q.text,
        q.category,
        embedding,
      );
      let answer: Awaited<ReturnType<typeof answerFromKnowledgeBase>> | null = null;
      try {
        answer = await answerFromKnowledgeBase({
          projectId: project.id,
          question: q.text,
          discussionContext: `${discussion.title}\n${discussion.body}`,
          preferExtractive: true,
        });
      } catch (error) {
        console.warn("[pipeline] KB answer failed:", error);
      }
      const inserted = await db
        .insert(questions)
        .values({
          projectId: project.id,
          discussionId: discussion.id,
          commentId: q.commentId ?? null,
          text: q.text,
          normalised: normaliseQuestion(q.text),
          category: q.category,
          topic: validated.topics[0] ?? validated.category,
          priority: q.priority,
          aiAnswer: answer?.answer ?? null,
          answerSources: (answer?.sources ?? []) as KnowledgeSource[],
          answerEngine: answer?.engine ?? null,
          answerModel: answer?.model ?? null,
          noReliableAnswer: answer ? answer.noReliableAnswer : true,
          clusterId: cluster.id,
          embedding,
        })
        .returning({ id: questions.id });

      if (q.priority === "high") {
        await createNotification(db, {
          organisationId: project.organisationId,
          projectId: project.id,
          type: "question",
          title: `High-priority question: ${q.text.slice(0, 90)}`,
          body: answer?.answer
            ? "A knowledge-base answer is ready for review in the Response Studio."
            : "No reliable knowledge-base answer yet — review and add content.",
          link: `/app/questions`,
          dedupeKey: `question:${inserted[0].id}`,
        });
      }
    }
  }

  /* Opportunity materialisation. */
  if (validated.opportunityScore >= 40) {
    await db
      .insert(opportunities)
      .values({
        projectId: project.id,
        discussionId: discussion.id,
        level: validated.opportunityLevel,
        score: validated.opportunityScore,
        reasons: validated.opportunityReasons,
        product: validated.category,
        nextAction: validated.recommendedAction,
      })
      .onConflictDoUpdate({
        target: opportunities.discussionId,
        set: {
          level: validated.opportunityLevel,
          score: validated.opportunityScore,
          reasons: validated.opportunityReasons,
          product: validated.category,
          nextAction: validated.recommendedAction,
        },
      });
  }

  /* Competitor mentions. */
  for (const name of validated.competitors) {
    const competitor = watchlist.find(
      (c) =>
        c.name.toLowerCase() === name.toLowerCase() ||
        c.aliases.some((a) => a.toLowerCase() === name.toLowerCase()),
    );
    if (!competitor) continue;
    await db
      .insert(competitorMentions)
      .values({
        projectId: project.id,
        competitorId: competitor.id,
        discussionId: discussion.id,
        sentiment: validated.sentiment,
        context: validated.summary,
      })
      .onConflictDoNothing();
    if (validated.sentiment === "negative") {
      await createNotification(db, {
        organisationId: project.organisationId,
        projectId: project.id,
        type: "competitor_negative",
        title: `Negative feedback about ${competitor.name}`,
        body: validated.summary.slice(0, 300),
        link: `/app/competitors`,
        dedupeKey: `competitor-negative:${competitor.id}:${discussion.id}`,
      });
    }
  }

  /* High-value opportunity notification. */
  if (validated.opportunityScore >= 65) {
    await createNotification(db, {
      organisationId: project.organisationId,
      projectId: project.id,
      type: "opportunity",
      title: `High-priority opportunity (${validated.opportunityScore}/100)`,
      body: validated.summary.slice(0, 300),
      link: `/app/opportunities`,
      dedupeKey: `opportunity:${discussion.id}`,
    });
  }

  await db.insert(auditLogs).values({
    organisationId: project.organisationId,
    actorType: "system",
    action: "discussion.analyse",
    entity: "discussion",
    entityId: discussion.id,
    meta: { engine, model, score: validated.opportunityScore },
  });

  return {
    ok: true,
    engine,
    questions: newQuestions.length,
    score: validated.opportunityScore,
  };
}

export async function processDocument(documentId: string) {
  const chunks = await indexDocument(documentId);
  const doc = await getDb()
    .select({ projectId: knowledgeDocuments.projectId })
    .from(knowledgeDocuments)
    .where(eq(knowledgeDocuments.id, documentId))
    .limit(1);
  if (doc[0]) {
    const project = await getDb()
      .select({ organisationId: projects.organisationId })
      .from(projects)
      .where(eq(projects.id, doc[0].projectId))
      .limit(1);
    if (project[0]) {
      await getDb().insert(auditLogs).values({
        organisationId: project[0].organisationId,
        actorType: "system",
        action: "knowledge.index",
        entity: "knowledge_document",
        entityId: documentId,
        meta: { chunks },
      });
    }
  }
  return { ok: true, chunks };
}

export async function cleanupExpiredData() {
  const db = getDb();
  const orgs = await db
    .select({ id: organisations.id, retentionDays: organisations.retentionDays })
    .from(organisations);
  let removed = 0;
  for (const org of orgs) {
    const cutoff = new Date(Date.now() - org.retentionDays * 24 * 60 * 60 * 1000);
    const deleted = await db.execute(sql`
      DELETE FROM discussions
      WHERE fetched_at < ${cutoff.toISOString()}::timestamptz
        AND project_id IN (SELECT id FROM projects WHERE organisation_id = ${org.id})
      RETURNING id
    `);
    removed += deleted.length;
  }
  await db.execute(sql`DELETE FROM notifications WHERE created_at < now() - interval '180 days'`);
  await db.execute(sql`DELETE FROM jobs WHERE created_at < now() - interval '30 days' AND status IN ('done','failed')`);
  return { removed };
}

/** Recent questions for report generation and dashboards. */
export async function recentQuestionCounts(projectId: string, since: Date) {
  return getDb()
    .select({
      text: questions.normalised,
      count: sql<number>`count(*)`,
    })
    .from(questions)
    .where(and(eq(questions.projectId, projectId), gte(questions.detectedAt, since)))
    .groupBy(questions.normalised)
    .orderBy(desc(sql`count(*)`))
    .limit(10);
}
