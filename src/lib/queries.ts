import { and, desc, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  comments,
  competitorMentions,
  competitors,
  discussions,
  notifications,
  opportunities,
  questionClusters,
  questions,
  sources,
} from "@/db/schema";

export async function dashboardOverview(projectId: string) {
  const db = getDb();
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const since14d = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);

  const [totals, today, questionCount, highOpps, mentions, activeSources] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(discussions)
      .where(eq(discussions.projectId, projectId)),
    db
      .select({
        count: sql<number>`count(*)::int`,
        analysed: sql<number>`count(*) filter (where ${discussions.analysedAt} is not null)::int`,
      })
      .from(discussions)
      .where(and(eq(discussions.projectId, projectId), gte(discussions.fetchedAt, since24h))),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(questions)
      .where(eq(questions.projectId, projectId)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(opportunities)
      .where(and(eq(opportunities.projectId, projectId), gte(opportunities.score, 65))),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(competitorMentions)
      .where(eq(competitorMentions.projectId, projectId)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(sources)
      .where(and(eq(sources.projectId, projectId), eq(sources.enabled, true))),
  ]);

  const [sentiment, communities, categories, volume, trendQuestions, recent, topClusters, sourceHealth] =
    await Promise.all([
      db
        .select({ sentiment: discussions.sentiment, count: sql<number>`count(*)::int` })
        .from(discussions)
        .where(eq(discussions.projectId, projectId))
        .groupBy(discussions.sentiment),
      db
        .select({ community: discussions.community, count: sql<number>`count(*)::int` })
        .from(discussions)
        .where(
          and(
            eq(discussions.projectId, projectId),
            sql`${discussions.community} is not null`,
          ),
        )
        .groupBy(discussions.community)
        .orderBy(desc(sql`count(*)`))
        .limit(5),
      db
        .select({ category: discussions.category, count: sql<number>`count(*)::int` })
        .from(discussions)
        .where(and(eq(discussions.projectId, projectId), sql`${discussions.category} is not null`))
        .groupBy(discussions.category)
        .orderBy(desc(sql`count(*)`))
        .limit(6),
      db
        .select({
          day: sql<string>`to_char(date_trunc('day', ${discussions.fetchedAt}), 'YYYY-MM-DD')`,
          count: sql<number>`count(*)::int`,
        })
        .from(discussions)
        .where(and(eq(discussions.projectId, projectId), gte(discussions.fetchedAt, since14d)))
        .groupBy(sql`date_trunc('day', ${discussions.fetchedAt})`)
        .orderBy(sql`date_trunc('day', ${discussions.fetchedAt})`),
      db
        .select({
          day: sql<string>`to_char(date_trunc('day', ${questions.detectedAt}), 'YYYY-MM-DD')`,
          count: sql<number>`count(*)::int`,
        })
        .from(questions)
        .where(and(eq(questions.projectId, projectId), gte(questions.detectedAt, since14d)))
        .groupBy(sql`date_trunc('day', ${questions.detectedAt})`)
        .orderBy(sql`date_trunc('day', ${questions.detectedAt})`),
      db
        .select({
          id: discussions.id,
          title: discussions.title,
          summary: discussions.summary,
          score: discussions.opportunityScore,
          sentiment: discussions.sentiment,
          category: discussions.category,
          url: discussions.url,
          community: discussions.community,
          fetchedAt: discussions.fetchedAt,
        })
        .from(discussions)
        .where(and(eq(discussions.projectId, projectId), gte(discussions.opportunityScore, 40)))
        .orderBy(desc(discussions.opportunityScore), desc(discussions.fetchedAt))
        .limit(5),
      db
        .select({
          id: questionClusters.id,
          question: questionClusters.canonicalQuestion,
          count: questionClusters.count,
          category: questionClusters.category,
        })
        .from(questionClusters)
        .where(eq(questionClusters.projectId, projectId))
        .orderBy(desc(questionClusters.count))
        .limit(5),
      db
        .select({
          id: sources.id,
          name: sources.name,
          type: sources.type,
          status: sources.status,
          lastSyncAt: sources.lastSyncAt,
          lastError: sources.lastError,
        })
        .from(sources)
        .where(eq(sources.projectId, projectId))
        .orderBy(desc(sources.createdAt))
        .limit(6),
    ]);

  const sentimentMap: Record<string, number> = {
    positive: 0,
    neutral: 0,
    negative: 0,
    mixed: 0,
  };
  for (const row of sentiment) if (row.sentiment) sentimentMap[row.sentiment] = Number(row.count);

  return {
    totals: {
      discussions: Number(totals[0]?.count ?? 0),
      newToday: Number(today[0]?.count ?? 0),
      analyzedToday: Number(today[0]?.analysed ?? 0),
      questions: Number(questionCount[0]?.count ?? 0),
      highOpportunities: Number(highOpps[0]?.count ?? 0),
      competitorMentions: Number(mentions[0]?.count ?? 0),
      activeSources: Number(activeSources[0]?.count ?? 0),
    },
    sentiment: sentimentMap,
    communities: communities.map((c) => ({ name: c.community ?? "Unknown", count: Number(c.count) })),
    categories: categories.map((c) => ({ name: c.category ?? "Uncategorised", count: Number(c.count) })),
    volume: volume.map((v) => ({ label: v.day, value: Number(v.count) })),
    questionTrend: trendQuestions.map((v) => ({ label: v.day, value: Number(v.count) })),
    recent,
    topClusters: topClusters.map((c) => ({ ...c, count: Number(c.count) })),
    sourceHealth,
  };
}

export async function unreadNotificationCount(organisationId: string) {
  const rows = await getDb()
    .select({ count: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.organisationId, organisationId), sql`${notifications.readAt} is null`));
  return Number(rows[0]?.count ?? 0);
}

export async function feedData(
  projectId: string,
  filters: {
    sentiment?: string;
    minScore?: number;
    sourceId?: string;
    competitorId?: string;
    search?: string;
    limit?: number;
  } = {},
) {
  const db = getDb();
  const conditions = [eq(discussions.projectId, projectId)];
  if (filters.sentiment && ["positive", "neutral", "negative", "mixed"].includes(filters.sentiment)) {
    conditions.push(sql`${discussions.sentiment} = ${filters.sentiment}`);
  }
  if (filters.minScore) conditions.push(gte(discussions.opportunityScore, filters.minScore));
  if (filters.sourceId) conditions.push(eq(discussions.sourceId, filters.sourceId));
  if (filters.competitorId) {
    conditions.push(
      sql`exists (select 1 from competitor_mentions cm where cm.discussion_id = ${discussions.id} and cm.competitor_id = ${filters.competitorId})`,
    );
  }
  if (filters.search) {
    const q = `%${filters.search.toLowerCase()}%`;
    conditions.push(sql`(lower(${discussions.title}) like ${q} or lower(${discussions.body}) like ${q})`);
  }
  return db
    .select({
      id: discussions.id,
      title: discussions.title,
      body: discussions.body,
      url: discussions.url,
      community: discussions.community,
      author: discussions.author,
      publishedAt: discussions.publishedAt,
      fetchedAt: discussions.fetchedAt,
      category: discussions.category,
      topics: discussions.topics,
      sentiment: discussions.sentiment,
      opportunityScore: discussions.opportunityScore,
      summary: discussions.summary,
      sourceType: sources.type,
      sourceName: sources.name,
      analysedAt: discussions.analysedAt,
      aiEngine: discussions.aiEngine,
    })
    .from(discussions)
    .innerJoin(sources, eq(sources.id, discussions.sourceId))
    .where(and(...conditions))
    .orderBy(desc(discussions.fetchedAt))
    .limit(filters.limit ?? 60);
}

export async function questionList(
  projectId: string,
  filters: { status?: string; priority?: string; search?: string; limit?: number } = {},
) {
  const db = getDb();
  const conditions = [eq(questions.projectId, projectId)];
  if (filters.status && ["new", "reviewed", "answered", "archived"].includes(filters.status)) {
    conditions.push(sql`${questions.status} = ${filters.status}`);
  }
  if (filters.priority && ["high", "medium", "low"].includes(filters.priority)) {
    conditions.push(sql`${questions.priority} = ${filters.priority}`);
  }
  if (filters.search) {
    const q = `%${filters.search.toLowerCase()}%`;
    conditions.push(sql`lower(${questions.text}) like ${q}`);
  }
  return db
    .select({
      id: questions.id,
      text: questions.text,
      category: questions.category,
      priority: questions.priority,
      status: questions.status,
      aiAnswer: questions.aiAnswer,
      noReliableAnswer: questions.noReliableAnswer,
      answerSources: questions.answerSources,
      detectedAt: questions.detectedAt,
      clusterId: questions.clusterId,
      discussionId: questions.discussionId,
      discussionTitle: discussions.title,
      discussionUrl: discussions.url,
      community: discussions.community,
      sourceType: sources.type,
      clusterCount: questionClusters.count,
    })
    .from(questions)
    .innerJoin(discussions, eq(discussions.id, questions.discussionId))
    .innerJoin(sources, eq(sources.id, discussions.sourceId))
    .leftJoin(questionClusters, eq(questionClusters.id, questions.clusterId))
    .where(and(...conditions))
    .orderBy(
      sql`case ${questions.priority} when 'high' then 0 when 'medium' then 1 else 2 end`,
      desc(questions.detectedAt),
    )
    .limit(filters.limit ?? 100);
}

export async function opportunityList(projectId: string, level?: string) {
  const db = getDb();
  const conditions = [eq(opportunities.projectId, projectId)];
  if (level && ["high", "medium", "low"].includes(level)) {
    conditions.push(sql`${opportunities.level} = ${level}`);
  }
  return db
    .select({
      id: opportunities.id,
      level: opportunities.level,
      score: opportunities.score,
      reasons: opportunities.reasons,
      product: opportunities.product,
      nextAction: opportunities.nextAction,
      status: opportunities.status,
      createdAt: opportunities.createdAt,
      discussionId: opportunities.discussionId,
      title: discussions.title,
      summary: discussions.summary,
      url: discussions.url,
      community: discussions.community,
      sentiment: discussions.sentiment,
      purchaseIntent: discussions.purchaseIntent,
    })
    .from(opportunities)
    .innerJoin(discussions, eq(discussions.id, opportunities.discussionId))
    .where(and(...conditions))
    .orderBy(desc(opportunities.score), desc(opportunities.createdAt))
    .limit(100);
}

export async function competitorList(projectId: string) {
  const db = getDb();
  const rows = await db
    .select({
      id: competitors.id,
      name: competitors.name,
      aliases: competitors.aliases,
      website: competitors.website,
      isAuto: competitors.isAuto,
      mentions: sql<number>`count(${competitorMentions.id})::int`,
      negative: sql<number>`count(*) filter (where ${competitorMentions.sentiment} = 'negative')::int`,
      positive: sql<number>`count(*) filter (where ${competitorMentions.sentiment} = 'positive')::int`,
    })
    .from(competitors)
    .leftJoin(competitorMentions, eq(competitorMentions.competitorId, competitors.id))
    .where(eq(competitors.projectId, projectId))
    .groupBy(competitors.id, competitors.name, competitors.aliases, competitors.website, competitors.isAuto)
    .orderBy(desc(sql`count(${competitorMentions.id})`));
  const recent = await db
    .select({
      id: competitorMentions.id,
      competitorId: competitorMentions.competitorId,
      sentiment: competitorMentions.sentiment,
      context: competitorMentions.context,
      createdAt: competitorMentions.createdAt,
      discussionTitle: discussions.title,
      discussionUrl: discussions.url,
      competitorName: competitors.name,
    })
    .from(competitorMentions)
    .innerJoin(competitors, eq(competitors.id, competitorMentions.competitorId))
    .innerJoin(discussions, eq(discussions.id, competitorMentions.discussionId))
    .where(eq(competitorMentions.projectId, projectId))
    .orderBy(desc(competitorMentions.createdAt))
    .limit(30);
  return {
    competitors: rows.map((r) => ({
      ...r,
      mentions: Number(r.mentions),
      negative: Number(r.negative),
      positive: Number(r.positive),
    })),
    recent,
  };
}

export async function commentsForDiscussion(discussionId: string) {
  return getDb()
    .select()
    .from(comments)
    .where(eq(comments.discussionId, discussionId))
    .orderBy(desc(comments.publishedAt))
    .limit(25);
}
