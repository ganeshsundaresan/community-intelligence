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

/** Moderation boilerplate and rule notices are not customer questions. */
const QUESTION_NOISE =
  /(contact the moderators|message\/compose|unfair exceptions|attempts at appeals|will result in a ban|subreddit rules|read the rules|automoderator|automod|banned from|report this post|community rules)/i;

function isReportNoise(value: string): boolean {
  return QUESTION_NOISE.test(value);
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
    topQuestions: questionRows
      .filter((q) => !isReportNoise(q.text))
      .map((q) => ({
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

  const W = 595.28;
  const H = 841.89;
  const M = 46;
  const MAX = W - M * 2;

  const NAVY = rgb(0.075, 0.067, 0.125);
  const PURPLE = rgb(0.545, 0.361, 0.965);
  const PURPLE_SOFT = rgb(0.965, 0.957, 0.998);
  const CYAN = rgb(0.13, 0.62, 0.72);
  const GREEN = rgb(0.16, 0.6, 0.4);
  const RED = rgb(0.82, 0.27, 0.33);
  const AMBER = rgb(0.83, 0.6, 0.16);
  const GRAY = rgb(0.42, 0.44, 0.51);
  const MUTED = rgb(0.58, 0.59, 0.65);
  const LINE = rgb(0.89, 0.89, 0.93);
  const PAPER = rgb(0.975, 0.975, 0.987);

  const content = args.content;
  const periodLabel = `${content.period.charAt(0).toUpperCase()}${content.period.slice(1)}`;
  const dateRange = `${fmtDate(content.periodStart)} - ${fmtDate(content.periodEnd)}`;
  const generated = fmtDate(content.generatedAt || new Date().toISOString());
  const summary = args.summary?.trim() || "No narrative summary was generated for this period.";

  pdf.setTitle("Community Intel - Industry Report");
  pdf.setAuthor("Community Intel");
  pdf.setSubject(`${periodLabel} community intelligence report`);
  pdf.setCreator("Community Intel");

  let page = pdf.addPage([W, H]);
  let y = H;

  function sanitize(value: string): string {
    return value
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, "-")
      .replace(/•/g, "-")
      .replace(/ /g, " ")
      .replace(/[^\x20-\x7E£]/g, "?")
      .replace(/\s+/g, " ")
      .trim();
  }

  function wrap(text: string, size: number, fnt: typeof font, width = MAX): string[] {
    const words = sanitize(text).split(" ").filter(Boolean);
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (fnt.widthOfTextAtSize(test, size) > width) {
        if (line) lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  }

  function shortLabel(value: string): string {
    return value.split(",")[0].trim() || value;
  }

  function fit(text: string, size: number, fnt: typeof font, width: number): string {
    const clean = sanitize(text);
    if (fnt.widthOfTextAtSize(clean, size) <= width) return clean;
    let cut = clean;
    while (cut.length > 1 && fnt.widthOfTextAtSize(`${cut}...`, size) > width) {
      cut = cut.slice(0, -1);
    }
    return `${cut.trimEnd()}...`;
  }

  function text(value: string, x: number, yy: number, size: number, fnt: typeof font, color = GRAY) {
    page.drawText(sanitize(value), { x, y: yy, size, font: fnt, color });
  }

  function rightText(value: string, rightX: number, yy: number, size: number, fnt: typeof font, color = GRAY) {
    const clean = sanitize(value);
    page.drawText(clean, {
      x: rightX - fnt.widthOfTextAtSize(clean, size),
      y: yy,
      size,
      font: fnt,
      color,
    });
  }

  function continuationHeader() {
    page.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: PURPLE });
    text("COMMUNITY INTEL", M, H - 26, 7.5, bold, GRAY);
    rightText("Industry Report", W - M, H - 26, 7.5, bold, GRAY);
    page.drawLine({ start: { x: M, y: H - 34 }, end: { x: W - M, y: H - 34 }, thickness: 0.5, color: LINE });
  }

  function newPage() {
    page = pdf.addPage([W, H]);
    continuationHeader();
    y = H - 62;
  }

  function ensure(space: number) {
    if (y - space < 56) newPage();
  }

  function section(title: string, minHeight = 0) {
    ensure(48 + minHeight);
    if (y < H - 70) y -= 8;
    text(title.toUpperCase(), M, y, 9.5, bold, PURPLE);
    page.drawRectangle({ x: M, y: y - 5, width: 34, height: 2, color: PURPLE });
    y -= 20;
  }

  function paragraph(value: string, size = 9.5) {
    const lines = wrap(value, size, font);
    const height = lines.length * 13 + 20;
    ensure(height + 8);
    page.drawRectangle({ x: M, y: y - height, width: MAX, height, color: PURPLE_SOFT });
    page.drawRectangle({ x: M, y: y - height, width: 3, height, color: PURPLE });
    let yy = y - 14;
    for (const line of lines) {
      text(line, M + 14, yy, size, font, rgb(0.22, 0.22, 0.28));
      yy -= 13;
    }
    y -= height + 8;
  }

  function emptyNote(message: string) {
    ensure(22);
    text(message, M, y, 9, font, MUTED);
    y -= 18;
  }

  function bars(title: string, items: { label: string; value: number }[], color = PURPLE) {
    const shown = items.slice(0, 8);
    section(title, shown.length ? Math.min(shown.length, 8) * 13 + 8 : 0);
    if (shown.length === 0) {
      emptyNote("No data for this period.");
      return;
    }
    const max = Math.max(...shown.map((item) => item.value), 1);
    const labelWidth = 150;
    const barMax = MAX - labelWidth - 42;
    for (const item of shown) {
      ensure(15);
      text(fit(shortLabel(item.label), 8.5, font, labelWidth - 8), M, y - 6, 8.5, font, GRAY);
      page.drawRectangle({ x: M + labelWidth, y: y - 8, width: barMax, height: 7, color: rgb(0.935, 0.93, 0.97) });
      page.drawRectangle({
        x: M + labelWidth,
        y: y - 8,
        width: Math.max(2, barMax * (item.value / max)),
        height: 7,
        color,
      });
      text(String(item.value), M + labelWidth + barMax + 8, y - 7, 8.5, bold, NAVY);
      y -= 13;
    }
    y -= 2;
  }

  function sentiment() {
    section("Sentiment mix", 64);
    const order = ["positive", "neutral", "mixed", "negative"] as const;
    const colors = { positive: GREEN, neutral: rgb(0.62, 0.65, 0.72), mixed: AMBER, negative: RED };
    const total = order.reduce((sum, key) => sum + (content.sentiment[key] ?? 0), 0);
    if (total === 0) {
      emptyNote("No sentiment data for this period.");
      return;
    }
    ensure(74);
    page.drawRectangle({ x: M, y: y - 14, width: MAX, height: 14, color: rgb(0.94, 0.94, 0.96) });
    let x = M;
    for (const key of order) {
      const value = content.sentiment[key] ?? 0;
      if (!value) continue;
      const width = MAX * (value / total);
      page.drawRectangle({ x, y: y - 14, width, height: 14, color: colors[key] });
      x += width;
    }
    y -= 26;
    order.forEach((key, index) => {
      const value = content.sentiment[key] ?? 0;
      const percent = Math.round((value / total) * 100);
      const col = index % 2;
      const row = Math.floor(index / 2);
      const lx = M + col * (MAX / 2);
      const ly = y - row * 17;
      page.drawRectangle({ x: lx, y: ly - 6, width: 7, height: 7, color: colors[key] });
      text(`${key.charAt(0).toUpperCase()}${key.slice(1)}  ${value} (${percent}%)`, lx + 12, ly - 6, 8.5, font, GRAY);
    });
    y -= 44;
  }

  function questions() {
    const items = content.topQuestions.filter((item) => !isReportNoise(item.text)).slice(0, 10);
    section("Most frequent questions", Math.min(items.length, 3) * 32 + 8);
    if (items.length === 0) {
      emptyNote("No questions were extracted in this period.");
      return;
    }
    items.forEach((item, index) => {
      const lines = wrap(item.text, 9, font, MAX - 58).slice(0, 2);
      const height = lines.length * 12 + 16;
      ensure(height + 4);
      if (index % 2 === 0) {
        page.drawRectangle({ x: M, y: y - height, width: MAX, height, color: PAPER });
      }
      let yy = y - 12;
      for (const line of lines) {
        text(line, M + 8, yy, 9, font, rgb(0.2, 0.2, 0.26));
        yy -= 12;
      }
      if (item.category) text(shortLabel(item.category), M + 8, y - height + 3, 7.2, font, MUTED);
      rightText(`${item.count}x`, W - M - 8, y - 13, 9.5, bold, PURPLE);
      y -= height + 3;
    });
    y -= 4;
  }

  function competitors() {
    const items = content.competitors.slice(0, 10);
    section("Competitor mentions", 34 + Math.min(items.length, 3) * 17);
    if (items.length === 0) {
      emptyNote("No competitor mentions in this period.");
      return;
    }
    ensure(20);
    text("BRAND", M, y, 7.2, bold, MUTED);
    rightText("MENTIONS", W - M - 62, y, 7.2, bold, MUTED);
    rightText("NEGATIVE", W - M, y, 7.2, bold, MUTED);
    y -= 12;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE });
    y -= 8;
    items.forEach((item) => {
      ensure(18);
      text(fit(item.name, 9, font, MAX - 130), M, y - 8, 9, bold, rgb(0.18, 0.18, 0.24));
      rightText(String(item.mentions), W - M - 62, y - 8, 9, font, GRAY);
      rightText(String(item.negative), W - M, y - 8, 9, bold, item.negative > 0 ? RED : MUTED);
      y -= 17;
    });
    y -= 4;
  }

  function opportunities() {
    const items = content.opportunities.slice(0, 8);
    section("Top opportunities", Math.min(items.length, 5) * 38 + 6);
    if (items.length === 0) {
      emptyNote("No high-intent opportunities in this period.");
      return;
    }
    for (const item of items) {
      const lines = wrap(item.title, 9, font, MAX - 62).slice(0, 2);
      const height = lines.length * 12 + 18;
      ensure(height + 6);
      page.drawRectangle({ x: M, y: y - height + 4, width: 38, height: 18, color: PURPLE });
      const scoreLabel = String(item.score);
      text(scoreLabel, M + 19 - bold.widthOfTextAtSize(scoreLabel, 9) / 2, y - height + 10, 9, bold, rgb(1, 1, 1));
      let yy = y - 12;
      for (const line of lines) {
        text(line, M + 48, yy, 9, font, rgb(0.2, 0.2, 0.26));
        yy -= 12;
      }
      rightText(item.level.toUpperCase(), W - M, y - 12, 7.2, bold, item.level === "high" ? RED : MUTED);
      y -= height + 6;
    }
    y -= 4;
  }

  function recommendations() {
    const items = content.recommendations.slice(0, 6);
    section("Recommended actions", Math.min(items.length, 2) * 50 + 6);
    if (items.length === 0) {
      emptyNote("No recommendations were generated for this period.");
      return;
    }
    items.forEach((item, index) => {
      const lines = wrap(item, 9.5, font, MAX - 52);
      const height = Math.max(36, lines.length * 13 + 20);
      ensure(height + 8);
      page.drawRectangle({ x: M, y: y - height, width: MAX, height, color: PURPLE_SOFT });
      page.drawRectangle({ x: M, y: y - height, width: 20, height, color: PURPLE });
      text(String(index + 1), M + 10 - bold.widthOfTextAtSize(String(index + 1), 10) / 2, y - height / 2 - 3, 10, bold, rgb(1, 1, 1));
      let yy = y - 15;
      for (const line of lines) {
        text(line, M + 34, yy, 9.5, font, rgb(0.2, 0.2, 0.27));
        yy -= 13;
      }
      y -= height + 8;
    });
  }

  function reportDetails() {
    const communities = content.topCommunities.slice(0, 5).map((item) => item.community).join(", ") || "-";
    const rows: [string, string][] = [
      ["Reporting period", dateRange],
      ["Communities monitored", communities],
      ["Generated", `${generated} by Community Intel`],
    ];
    section("Report details", rows.length * 20 + 14);
    const height = rows.length * 20 + 14;
    page.drawRectangle({ x: M, y: y - height, width: MAX, height, color: PAPER, borderColor: LINE, borderWidth: 0.5 });
    let yy = y - 17;
    rows.forEach(([label, value]) => {
      text(label.toUpperCase(), M + 12, yy, 7.2, bold, MUTED);
      text(fit(value, 8.8, font, MAX - 180), M + 150, yy, 8.8, font, rgb(0.22, 0.22, 0.28));
      yy -= 20;
    });
    y -= height + 8;
  }

  // ---- Cover / page one -------------------------------------------------
  page.drawRectangle({ x: 0, y: H - 200, width: W, height: 200, color: NAVY });
  page.drawRectangle({ x: M, y: H - 204, width: 68, height: 4, color: PURPLE });
  text("COMMUNITY INTEL", M, H - 54, 9, bold, rgb(0.78, 0.72, 1));
  text("Industry Report", M, H - 92, 30, bold, rgb(1, 1, 1));
  text(`${periodLabel} intelligence report`, M, H - 120, 11, font, rgb(0.86, 0.86, 0.94));
  text(dateRange, M, H - 140, 9.5, font, rgb(0.68, 0.68, 0.8));
  text(`Generated ${generated}`, M, H - 157, 8, font, rgb(0.58, 0.58, 0.72));
  rightText("MARKET & COMMUNITY INTELLIGENCE", W - M, H - 54, 7, bold, rgb(0.62, 0.56, 0.82));

  y = H - 230;
  const metrics = [
    { label: "New discussions", value: content.metrics.newDiscussions },
    { label: "Questions", value: content.metrics.questions },
    { label: "High-intent leads", value: content.metrics.highOpportunities },
    { label: "Competitor mentions", value: content.metrics.competitorMentions },
    { label: "New communities", value: content.metrics.newCommunities },
    {
      label: "Net sentiment",
      value: (content.sentiment.positive ?? 0) - (content.sentiment.negative ?? 0),
    },
  ];
  const cardW = (MAX - 14) / 2;
  const cardH = 58;
  metrics.forEach((metric, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = M + col * (cardW + 14);
    const top = y - row * (cardH + 10);
    page.drawRectangle({ x, y: top - cardH, width: cardW, height: cardH, color: PURPLE_SOFT, borderColor: LINE, borderWidth: 0.5 });
    page.drawRectangle({ x, y: top - cardH, width: 4, height: cardH, color: col === 0 ? PURPLE : CYAN });
    text(metric.label.toUpperCase(), x + 14, top - 17, 7.2, bold, MUTED);
    const value = typeof metric.value === "number" ? metric.value.toLocaleString("en-GB") : String(metric.value);
    const prefix = metric.label === "Net sentiment" && metric.value > 0 ? "+" : "";
    text(`${prefix}${value}`, x + 14, top - 42, 21, bold, NAVY);
  });
  y -= 3 * (cardH + 10) + 10;

  section("Executive summary");
  paragraph(summary);

  sentiment();
  bars(
    "Top categories",
    content.topCategories.map((item) => ({ label: item.category, value: item.count })),
    PURPLE,
  );
  bars(
    "Trending topics",
    content.trendingTopics.map((item) => ({ label: item.topic, value: item.count })),
    CYAN,
  );
  bars(
    "Most active communities",
    content.topCommunities.map((item) => ({ label: item.community, value: item.count })),
    rgb(0.36, 0.45, 0.9),
  );

  questions();
  opportunities();
  competitors();
  recommendations();
  reportDetails();

  // ---- Footers ----------------------------------------------------------
  const pages = pdf.getPages();
  pages.forEach((p, index) => {
    p.drawLine({ start: { x: M, y: 42 }, end: { x: W - M, y: 42 }, thickness: 0.5, color: LINE });
    p.drawText("Community Intel", { x: M, y: 28, size: 7.5, font: bold, color: GRAY });
    p.drawText(`${periodLabel} report  ·  Generated ${generated}`, {
      x: M + 76,
      y: 28,
      size: 7.2,
      font,
      color: MUTED,
    });
    const label = `Page ${index + 1} of ${pages.length}`;
    p.drawText(label, {
      x: W - M - bold.widthOfTextAtSize(label, 7.2),
      y: 28,
      size: 7.2,
      font: bold,
      color: MUTED,
    });
  });

  return pdf.save();
}

function fmtDate(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
