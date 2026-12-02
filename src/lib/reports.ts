import { and, desc, eq, gte, sql } from "drizzle-orm";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { z } from "zod";
import { getDb } from "@/db";
import {
  competitorMentions,
  competitors,
  discussions,
  notifications,
  opportunities,
  projects,
  questionClusters,
  questions,
  reports,
} from "@/db/schema";
import { aiConfigured, chatJson } from "./ai";
import { enqueueJob } from "./jobs";

export type ReportPeriod = "daily" | "weekly" | "monthly";

export type ReportContent = {
  period: ReportPeriod;
  periodStart: string;
  periodEnd: string;
  metrics: {
    newDiscussions: number;
    questions: number;
    highOpportunities: number;
    competitorMentions: number;
    newCommunities: number;
  };
  sentiment: Record<string, number>;
  topQuestions: { text: string; count: number; category: string | null }[];
  trendingTopics: { topic: string; count: number }[];
  topCategories: { category: string; count: number }[];
  topCommunities: { community: string; count: number }[];
  competitors: { name: string; mentions: number; negative: number }[];
  opportunities: { title: string; score: number; level: string; url: string }[];
  recommendations: string[];
  generatedAt: string;
};

function periodStart(type: ReportPeriod): Date {
  const days = type === "daily" ? 1 : type === "weekly" ? 7 : 30;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

const narrativeSchema = z.object({
  summary: z.string().max(1200),
  recommendations: z.array(z.string().max(300)).max(6).default([]),
});

export async function buildReportContent(
  projectId: string,
  type: ReportPeriod,
): Promise<ReportContent> {
  const db = getDb();
  const since = periodStart(type);

  const [counts, sentimentRows, questionRows, topicRows, categoryRows, communityRows, competitorRows, opportunityRows] =
    await Promise.all([
      db
        .select({
          newDiscussions: sql<number>`count(*)::int`,
          highOpportunities: sql<number>`count(*) filter (where ${discussions.opportunityScore} >= 65)::int`,
        })
        .from(discussions)
        .where(and(eq(discussions.projectId, projectId), gte(discussions.fetchedAt, since))),
      db
        .select({ sentiment: discussions.sentiment, count: sql<number>`count(*)::int` })
        .from(discussions)
        .where(and(eq(discussions.projectId, projectId), gte(discussions.fetchedAt, since)))
        .groupBy(discussions.sentiment),
      db
        .select({
          text: questionClusters.canonicalQuestion,
          count: questionClusters.count,
          category: questionClusters.category,
        })
        .from(questionClusters)
        .where(
          and(eq(questionClusters.projectId, projectId), gte(questionClusters.lastSeenAt, since)),
        )
        .orderBy(desc(questionClusters.count))
        .limit(8),
      db.execute(sql`
        SELECT topic, count(*)::int AS count
        FROM (
          SELECT unnest(topics) AS topic
          FROM discussions
          WHERE project_id = ${projectId}
            AND fetched_at >= ${since.toISOString()}::timestamptz
        ) t
        GROUP BY topic
        ORDER BY count(*) DESC
        LIMIT 8
      `) as Promise<{ topic: string; count: number }[]>,
      db
        .select({ category: discussions.category, count: sql<number>`count(*)::int` })
        .from(discussions)
        .where(
          and(
            eq(discussions.projectId, projectId),
            gte(discussions.fetchedAt, since),
            sql`${discussions.category} is not null`,
          ),
        )
        .groupBy(discussions.category)
        .orderBy(desc(sql`count(*)`))
        .limit(8),
      db
        .select({ community: discussions.community, count: sql<number>`count(*)::int` })
        .from(discussions)
        .where(
          and(
            eq(discussions.projectId, projectId),
            gte(discussions.fetchedAt, since),
            sql`${discussions.community} is not null`,
          ),
        )
        .groupBy(discussions.community)
        .orderBy(desc(sql`count(*)`))
        .limit(6),
      db
        .select({
          name: competitors.name,
          mentions: sql<number>`count(${competitorMentions.id})::int`,
          negative: sql<number>`count(*) filter (where ${competitorMentions.sentiment} = 'negative')::int`,
        })
        .from(competitors)
        .leftJoin(
          competitorMentions,
          and(
            eq(competitorMentions.competitorId, competitors.id),
            gte(competitorMentions.createdAt, since),
          ),
        )
        .where(eq(competitors.projectId, projectId))
        .groupBy(competitors.id, competitors.name)
        .orderBy(desc(sql`count(${competitorMentions.id})`))
        .limit(8),
      db
        .select({
          title: discussions.title,
          score: opportunities.score,
          level: opportunities.level,
          url: discussions.url,
        })
        .from(opportunities)
        .innerJoin(discussions, eq(discussions.id, opportunities.discussionId))
        .where(and(eq(opportunities.projectId, projectId), gte(opportunities.createdAt, since)))
        .orderBy(desc(opportunities.score))
        .limit(8),
    ]);

  const questionCount = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(questions)
    .where(and(eq(questions.projectId, projectId), gte(questions.detectedAt, since)));

  const competitorMentionCount = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(competitorMentions)
    .where(and(eq(competitorMentions.projectId, projectId), gte(competitorMentions.createdAt, since)));

  const sentiment: Record<string, number> = {
    positive: 0,
    neutral: 0,
    negative: 0,
    mixed: 0,
  };
  for (const row of sentimentRows) {
    if (row.sentiment) sentiment[row.sentiment] = Number(row.count);
  }

  const content: ReportContent = {
    period: type,
    periodStart: since.toISOString(),
    periodEnd: new Date().toISOString(),
    metrics: {
      newDiscussions: Number(counts[0]?.newDiscussions ?? 0),
      questions: Number(questionCount[0]?.count ?? 0),
      highOpportunities: Number(counts[0]?.highOpportunities ?? 0),
      competitorMentions: Number(competitorMentionCount[0]?.count ?? 0),
      newCommunities: communityRows.length,
    },
    sentiment,
    topQuestions: questionRows.map((q) => ({
      text: q.text,
      count: Number(q.count),
      category: q.category,
    })),
    trendingTopics: topicRows.map((t) => ({ topic: t.topic, count: Number(t.count) })),
    topCategories: categoryRows
      .filter((c) => c.category)
      .map((c) => ({ category: c.category as string, count: Number(c.count) })),
    topCommunities: communityRows
      .filter((c) => c.community)
      .map((c) => ({ community: c.community as string, count: Number(c.count) })),
    competitors: competitorRows.map((c) => ({
      name: c.name,
      mentions: Number(c.mentions),
      negative: Number(c.negative),
    })),
    opportunities: opportunityRows.map((o) => ({
      title: o.title,
      score: o.score,
      level: o.level,
      url: o.url,
    })),
    recommendations: [],
    generatedAt: new Date().toISOString(),
  };
  return content;
}

function heuristicNarrative(content: ReportContent): { summary: string; recommendations: string[] } {
  const topQuestion = content.topQuestions[0];
  const topCompetitor = content.competitors.find((c) => c.mentions > 0);
  const recs: string[] = [];
  if (content.topQuestions.length > 0) {
    recs.push(`Publish or refresh an article answering: “${content.topQuestions[0].text}”.`);
  }
  if (content.metrics.highOpportunities > 0) {
    recs.push(
      `Review ${content.metrics.highOpportunities} high-priority opportunit${content.metrics.highOpportunities === 1 ? "y" : "ies"} and draft replies in the Response Studio.`,
    );
  }
  if (topCompetitor && topCompetitor.negative > 0) {
    recs.push(
      `Study recurring complaints about ${topCompetitor.name} (${topCompetitor.negative} negative mention${topCompetitor.negative === 1 ? "" : "s"}) and address the underlying concern in your own content.`,
    );
  }
  if (content.sentiment.negative > content.sentiment.positive) {
    recs.push("Negative sentiment outweighs positive this period — add reassurance content on faults, warranties and support.");
  }
  if (recs.length === 0) recs.push("Keep monitoring; volumes are low. Consider adding another community source.");
  const summary = `${content.metrics.newDiscussions} discussions were monitored in this ${content.period} window, producing ${content.metrics.questions} customer questions and ${content.metrics.highOpportunities} high-priority opportunities. ${
    topQuestion ? `The most repeated question was “${topQuestion.text}”.` : "No repeated question dominated this period."
  } ${topCompetitor && topCompetitor.mentions > 0 ? `${topCompetitor.name} was the most mentioned competitor (${topCompetitor.mentions} mentions).` : "Competitor mentions were limited."}`;
  return { summary, recommendations: recs };
}

export async function generateReport(
  projectId: string,
  type: ReportPeriod,
  force = false,
  options: { preferTemplate?: boolean } = {},
) {
  const db = getDb();
  const since = periodStart(type);
  if (!force) {
    const existing = await db
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          eq(reports.projectId, projectId),
          eq(reports.type, type),
          gte(reports.createdAt, since),
        ),
      )
      .limit(1);
    if (existing.length > 0) return existing[0].id;
  }

  const projectRows = await db
    .select({ name: projects.name, industry: projects.industry, organisationId: projects.organisationId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  const project = projectRows[0];

  const content = await buildReportContent(projectId, type);
  let narrative = heuristicNarrative(content);
  let engine: "openai" | "heuristic" = "heuristic";

  if (aiConfigured() && !options.preferTemplate) {
    try {
      const ai = await chatJson({
        system: `You write concise industry-intelligence briefings for a business.
Use only the supplied aggregates. Do not invent numbers, claims about competitors, or customer identities.
Return JSON: {"summary":"3-5 sentences","recommendations":["actionable item","..."]}.`,
        user: JSON.stringify({ project: project?.name, industry: project?.industry, ...content }),
        schema: narrativeSchema,
        temperature: 0.3,
        maxTokens: 800,
      });
      narrative = {
        summary: ai.summary,
        recommendations: ai.recommendations.length ? ai.recommendations : narrative.recommendations,
      };
      engine = "openai";
    } catch (error) {
      console.warn("[reports] narrative LLM failed, using template:", error);
    }
  }

  content.recommendations = narrative.recommendations;
  const inserted = await db
    .insert(reports)
    .values({
      projectId,
      type,
      periodStart: since,
      periodEnd: new Date(),
      summary: narrative.summary,
      content: content as unknown as Record<string, unknown>,
      engine,
    })
    .returning({ id: reports.id });
  const reportId = inserted[0].id;

  if (project) {
    const notification = await db
      .insert(notifications)
      .values({
        organisationId: project.organisationId,
        projectId,
        type: "report",
        title: `${type[0].toUpperCase()}${type.slice(1)} report ready`,
        body: narrative.summary.slice(0, 500),
        link: `/app/reports?id=${reportId}`,
        dedupeKey: `report-ready:${reportId}`,
      })
      .onConflictDoNothing()
      .returning({ id: notifications.id });
    if (notification[0]) {
      await enqueueJob("email_notification", { notificationId: notification[0].id });
    }
  }

  return reportId;
}

export function reportToCsv(content: ReportContent): string {
  const lines: string[][] = [["Section", "Item", "Value", "Details"]];
  lines.push(["Metrics", "New discussions", String(content.metrics.newDiscussions), ""]);
  lines.push(["Metrics", "Questions", String(content.metrics.questions), ""]);
  lines.push(["Metrics", "High-priority opportunities", String(content.metrics.highOpportunities), ""]);
  lines.push(["Metrics", "Competitor mentions", String(content.metrics.competitorMentions), ""]);
  for (const [k, v] of Object.entries(content.sentiment)) {
    lines.push(["Sentiment", k, String(v), ""]);
  }
  for (const q of content.topQuestions) lines.push(["Top question", q.text, String(q.count), q.category ?? ""]);
  for (const t of content.trendingTopics) lines.push(["Trending topic", t.topic, String(t.count), ""]);
  for (const c of content.topCommunities) lines.push(["Community", c.community, String(c.count), ""]);
  for (const c of content.competitors) {
    lines.push(["Competitor", c.name, String(c.mentions), `${c.negative} negative`]);
  }
  for (const o of content.opportunities) {
    lines.push(["Opportunity", o.title, String(o.score), `${o.level} · ${o.url}`]);
  }
  for (const r of content.recommendations) lines.push(["Recommendation", r, "", ""]);
  return lines
    .map((row) =>
      row
        .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
        .join(","),
    )
    .join("\r\n");
}

export async function reportToPdf(args: {
  title: string;
  content: ReportContent;
  summary: string;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pageWidth = 595;
  const pageHeight = 842;
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;

  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const sanitize = (s: string) =>
    s.replace(/[^\x20-\x7E£€–—’“”•]/g, "?").replace(/\s+/g, " ").trim();

  const wrap = (text: string, size: number): string[] => {
    const words = sanitize(text).split(" ");
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(test, size) > maxWidth) {
        if (line) lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines;
  };

  const ensure = (needed: number) => {
    if (y - needed < margin) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  const title = (text: string) => {
    ensure(30);
    page.drawText(sanitize(text), { x: margin, y, size: 16, font: bold, color: rgb(0.1, 0.1, 0.15) });
    y -= 24;
  };

  const heading = (text: string) => {
    ensure(24);
    y -= 6;
    page.drawText(sanitize(text), { x: margin, y, size: 11, font: bold, color: rgb(0.32, 0.25, 0.7) });
    y -= 16;
  };

  const body = (text: string, size = 10) => {
    for (const line of wrap(text, size)) {
      ensure(size + 5);
      page.drawText(line, { x: margin, y, size, font, color: rgb(0.2, 0.2, 0.25) });
      y -= size + 4;
    }
  };

  title(args.title);
  body(
    `${args.content.period.toUpperCase()} · ${new Date(args.content.periodStart).toLocaleDateString()} – ${new Date(args.content.periodEnd).toLocaleDateString()}`,
    9,
  );
  heading("Executive summary");
  body(args.summary);

  heading("Key metrics");
  body(
    `New discussions: ${args.content.metrics.newDiscussions}   Questions: ${args.content.metrics.questions}   High-priority opportunities: ${args.content.metrics.highOpportunities}   Competitor mentions: ${args.content.metrics.competitorMentions}`,
  );

  heading("Most frequent questions");
  for (const q of args.content.topQuestions) body(`• ${q.text} (${q.count}×)`, 9);

  heading("Trending topics");
  for (const t of args.content.trendingTopics.slice(0, 8)) body(`• ${t.topic} — ${t.count}`, 9);

  heading("Competitors");
  for (const c of args.content.competitors) {
    body(`• ${c.name}: ${c.mentions} mention(s), ${c.negative} negative`, 9);
  }

  heading("Top opportunities");
  for (const o of args.content.opportunities) body(`• [${o.score}] ${o.title}`, 9);

  heading("Recommendations");
  for (const r of args.content.recommendations) body(`• ${r}`, 9);

  heading("Sentiment mix");
  body(
    Object.entries(args.content.sentiment)
      .map(([k, v]) => `${k}: ${v}`)
      .join("   "),
    9,
  );

  return pdf.save();
}
