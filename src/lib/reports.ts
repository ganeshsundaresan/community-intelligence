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

export function isReportNoise(value: string): boolean {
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
  company?: string;
  project?: string;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdf.embedFont(StandardFonts.TimesRomanBold);

  const W = 595.28;
  const H = 841.89;
  const M = 54;
  const MAX = W - M * 2;

  const INK = rgb(0.12, 0.13, 0.15);
  const NAVY = rgb(0.12, 0.23, 0.36);
  const SLATE = rgb(0.4, 0.43, 0.47);
  const LIGHT = rgb(0.55, 0.57, 0.61);
  const RULE = rgb(0.8, 0.8, 0.78);
  const GREEN = rgb(0.25, 0.45, 0.36);
  const AMBER = rgb(0.62, 0.48, 0.2);
  const RED = rgb(0.55, 0.25, 0.25);

  const content = args.content;
  const company = (args.company || "Community Intel").trim();
  const project = (args.project || "").trim();
  const periodLabel = `${content.period.charAt(0).toUpperCase()}${content.period.slice(1)}`;
  const reportTitle = project ? `${project} Market Intelligence Report` : "Market Intelligence Report";
  const dateRange = `${fmtDate(content.periodStart)} - ${fmtDate(content.periodEnd)}`;
  const generated = fmtDate(content.generatedAt || new Date().toISOString());
  const summary = args.summary?.trim() || "No narrative summary was generated for this period.";

  pdf.setTitle(`${reportTitle} - ${periodLabel}`);
  pdf.setAuthor(company);
  pdf.setSubject(`${periodLabel} market intelligence report`);
  pdf.setCreator("Community Intel");

  let page = pdf.addPage([W, H]);
  let y = H;
  let sectionNo = 0;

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

  function wrap(value: string, size: number, fnt: typeof sans, width = MAX): string[] {
    const words = sanitize(value).split(" ").filter(Boolean);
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

  function fit(value: string, size: number, fnt: typeof sans, width: number): string {
    const clean = sanitize(value);
    if (fnt.widthOfTextAtSize(clean, size) <= width) return clean;
    let cut = clean;
    while (cut.length > 1 && fnt.widthOfTextAtSize(`${cut}...`, size) > width) cut = cut.slice(0, -1);
    return `${cut.trimEnd()}...`;
  }

  function shortLabel(value: string): string {
    return value.split(",")[0].trim() || value;
  }

  function text(value: string, x: number, yy: number, size: number, fnt: typeof sans, color = INK) {
    page.drawText(sanitize(value), { x, y: yy, size, font: fnt, color });
  }

  function rightText(value: string, rightX: number, yy: number, size: number, fnt: typeof sans, color = INK) {
    const clean = sanitize(value);
    page.drawText(clean, { x: rightX - fnt.widthOfTextAtSize(clean, size), y: yy, size, font: fnt, color });
  }

  function rule(yy: number, thickness = 0.6) {
    page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness, color: RULE });
  }

  function header() {
    text(company.toUpperCase(), M, H - 28, 7.4, sansBold, SLATE);
    rightText(reportTitle, W - M, H - 28, 7.4, sans, LIGHT);
    rule(H - 36);
  }

  function newPage() {
    page = pdf.addPage([W, H]);
    header();
    y = H - 58;
  }

  function ensure(space: number) {
    if (y - space < 56) newPage();
  }

  function section(title: string, minHeight = 0) {
    ensure(42 + minHeight);
    if (y < H - 70) y -= 12;
    sectionNo += 1;
    text(String(sectionNo).padStart(2, "0"), M, y, 8.5, sansBold, NAVY);
    text(title, M + 26, y - 1, 14, serifBold, INK);
    rule(y - 9);
    y -= 26;
  }

  function paragraph(value: string, size = 9.6) {
    const lines = wrap(value, size, sans);
    ensure(lines.length * 14 + 4);
    for (const line of lines) {
      ensure(15);
      text(line, M, y, size, sans, rgb(0.18, 0.19, 0.22));
      y -= 14;
    }
    y -= 8;
  }

  function emptyNote(message: string) {
    ensure(20);
    text(message, M, y, 8.8, sans, LIGHT);
    y -= 18;
  }

  function metricGrid() {
    section("Key metrics", 128);
    ensure(128);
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
    const cellW = MAX / 3;
    const cellH = 58;
    metrics.forEach((metric, index) => {
      const col = index % 3;
      const row = Math.floor(index / 3);
      const x = M + col * cellW;
      const top = y - row * cellH;
      if (col > 0) {
        page.drawLine({
          start: { x: x - 10, y: top - 2 },
          end: { x: x - 10, y: top - cellH + 12 },
          thickness: 0.5,
          color: RULE,
        });
      }
      text(metric.label.toUpperCase(), x, top - 12, 7.2, sansBold, SLATE);
      const value =
        typeof metric.value === "number" ? metric.value.toLocaleString("en-GB") : String(metric.value);
      const prefix = metric.label === "Net sentiment" && metric.value > 0 ? "+" : "";
      text(`${prefix}${value}`, x, top - 40, 21, serifBold, INK);
    });
    y -= 2 * cellH + 8;
    rule(y + 2);
    y -= 8;
  }

  function sentiment() {
    section("Sentiment", 64);
    const order = ["positive", "neutral", "mixed", "negative"] as const;
    const colors = { positive: GREEN, neutral: rgb(0.62, 0.64, 0.67), mixed: AMBER, negative: RED };
    const total = order.reduce((sum, key) => sum + (content.sentiment[key] ?? 0), 0);
    if (total === 0) {
      emptyNote("No sentiment data for this period.");
      return;
    }
    ensure(56);
    page.drawRectangle({ x: M, y: y - 9, width: MAX, height: 8, color: rgb(0.93, 0.93, 0.92) });
    let x = M;
    for (const key of order) {
      const value = content.sentiment[key] ?? 0;
      if (!value) continue;
      const width = MAX * (value / total);
      page.drawRectangle({ x, y: y - 9, width, height: 8, color: colors[key] });
      x += width;
    }
    y -= 22;
    let lx = M;
    for (const key of order) {
      const value = content.sentiment[key] ?? 0;
      const percent = Math.round((value / total) * 100);
      const label = `${key.charAt(0).toUpperCase()}${key.slice(1)} ${percent}%`;
      page.drawRectangle({ x: lx, y: y - 5, width: 6, height: 6, color: colors[key] });
      text(label, lx + 10, y - 5, 8.2, sans, SLATE);
      lx += Math.max(92, sans.widthOfTextAtSize(label, 8.2) + 34);
    }
    y -= 24;
  }

  function bars(title: string, items: { label: string; value: number }[], color = NAVY) {
    const shown = items.slice(0, 8);
    section(title, shown.length ? Math.min(shown.length, 8) * 13 + 6 : 0);
    if (shown.length === 0) {
      emptyNote("No data for this period.");
      return;
    }
    const max = Math.max(...shown.map((item) => item.value), 1);
    const labelWidth = 150;
    const barMax = MAX - labelWidth - 40;
    for (const item of shown) {
      ensure(14);
      text(fit(shortLabel(item.label), 8.4, sans, labelWidth - 10), M, y - 6, 8.4, sans, SLATE);
      page.drawRectangle({ x: M + labelWidth, y: y - 7, width: barMax, height: 5, color: rgb(0.92, 0.92, 0.91) });
      page.drawRectangle({
        x: M + labelWidth,
        y: y - 7,
        width: Math.max(1.5, barMax * (item.value / max)),
        height: 5,
        color,
      });
      text(String(item.value), M + labelWidth + barMax + 8, y - 6, 8.4, sansBold, INK);
      y -= 13;
    }
    y -= 4;
  }

  function themeColumns() {
    const left = content.topCategories.slice(0, 5).map((item) => ({ label: item.category, value: item.count }));
    const right = content.trendingTopics.slice(0, 5).map((item) => ({ label: item.topic, value: item.count }));
    const rows = Math.max(left.length, right.length);
    section("Top themes", rows ? 22 + rows * 14 : 0);
    if (!rows) {
      emptyNote("No theme data for this period.");
      return;
    }
    const colW = (MAX - 24) / 2;
    const labelW = 96;
    const barMax = colW - labelW - 24;
    text("CATEGORIES", M, y, 7.2, sansBold, LIGHT);
    text("TRENDING TOPICS", M + colW + 24, y, 7.2, sansBold, LIGHT);
    y -= 12;
    const leftMax = Math.max(...left.map((item) => item.value), 1);
    const rightMax = Math.max(...right.map((item) => item.value), 1);
    for (let index = 0; index < rows; index++) {
      ensure(14);
      const leftItem = left[index];
      if (leftItem) {
        text(fit(shortLabel(leftItem.label), 7.6, sans, labelW - 4), M, y - 6, 7.6, sans, SLATE);
        page.drawRectangle({ x: M + labelW, y: y - 7, width: barMax, height: 4, color: rgb(0.92, 0.92, 0.91) });
        page.drawRectangle({
          x: M + labelW,
          y: y - 7,
          width: Math.max(1.5, barMax * (leftItem.value / leftMax)),
          height: 4,
          color: NAVY,
        });
        text(String(leftItem.value), M + labelW + barMax + 6, y - 6, 7.8, sansBold, INK);
      }
      const rightItem = right[index];
      if (rightItem) {
        const x = M + colW + 24;
        text(fit(shortLabel(rightItem.label), 7.6, sans, labelW - 4), x, y - 6, 7.6, sans, SLATE);
        page.drawRectangle({ x: x + labelW, y: y - 7, width: barMax, height: 4, color: rgb(0.92, 0.92, 0.91) });
        page.drawRectangle({
          x: x + labelW,
          y: y - 7,
          width: Math.max(1.5, barMax * (rightItem.value / rightMax)),
          height: 4,
          color: rgb(0.3, 0.36, 0.44),
        });
        text(String(rightItem.value), x + labelW + barMax + 6, y - 6, 7.8, sansBold, INK);
      }
      y -= 14;
    }
    y -= 4;
  }

  function questions() {
    const items = content.topQuestions.filter((item) => !isReportNoise(item.text)).slice(0, 10);
    section("Most frequent questions", Math.min(items.length, 10) * 28 + 14);
    if (items.length === 0) {
      emptyNote("No questions were extracted in this period.");
      return;
    }
    text("#", M, y, 7.2, sansBold, LIGHT);
    text("QUESTION", M + 22, y, 7.2, sansBold, LIGHT);
    rightText("MENTIONS", W - M, y, 7.2, sansBold, LIGHT);
    y -= 8;
    rule(y);
    y -= 10;
    items.forEach((item, index) => {
      const lines = wrap(item.text, 9, sans, MAX - 70).slice(0, 2);
      const height = lines.length * 12 + 12;
      ensure(height + 4);
      text(String(index + 1).padStart(2, "0"), M, y - 9, 8, sansBold, LIGHT);
      let yy = y - 10;
      for (const line of lines) {
        text(line, M + 22, yy, 9, sans, rgb(0.18, 0.19, 0.22));
        yy -= 12;
      }
      rightText(String(item.count), W - M, y - 10, 9, sansBold, NAVY);
      y -= height;
      rule(y + 2, 0.4);
      y -= 3;
    });
    y -= 4;
  }

  function competitors() {
    const items = content.competitors.filter((item) => item.mentions > 0).slice(0, 10);
    section("Competitor mentions", 30 + Math.min(items.length, 10) * 16);
    if (items.length === 0) {
      emptyNote("No competitor mentions in this period.");
      return;
    }
    text("BRAND", M, y, 7.2, sansBold, LIGHT);
    rightText("MENTIONS", W - M - 64, y, 7.2, sansBold, LIGHT);
    rightText("NEGATIVE", W - M, y, 7.2, sansBold, LIGHT);
    y -= 8;
    rule(y);
    y -= 10;
    items.forEach((item) => {
      ensure(16);
      text(fit(item.name, 9, sansBold, MAX - 150), M, y - 9, 9, sansBold, rgb(0.18, 0.19, 0.22));
      rightText(String(item.mentions), W - M - 64, y - 9, 9, sans, SLATE);
      rightText(String(item.negative), W - M, y - 9, 9, sansBold, item.negative > 0 ? RED : LIGHT);
      y -= 16;
      rule(y + 2, 0.4);
    });
    y -= 6;
  }

  function opportunities() {
    const items = content.opportunities.slice(0, 8);
    section("Top opportunities", Math.min(items.length, 8) * 30 + 12);
    if (items.length === 0) {
      emptyNote("No high-intent opportunities in this period.");
      return;
    }
    text("SCORE", M, y, 7.2, sansBold, LIGHT);
    text("OPPORTUNITY", M + 44, y, 7.2, sansBold, LIGHT);
    rightText("PRIORITY", W - M, y, 7.2, sansBold, LIGHT);
    y -= 8;
    rule(y);
    y -= 10;
    for (const item of items) {
      const lines = wrap(item.title, 9, sans, MAX - 120).slice(0, 2);
      const height = lines.length * 12 + 14;
      ensure(height + 4);
      text(String(item.score), M, y - 8, 10, serifBold, NAVY);
      let yy = y - 10;
      for (const line of lines) {
        text(line, M + 44, yy, 9, sans, rgb(0.18, 0.19, 0.22));
        yy -= 12;
      }
      rightText(item.level.toUpperCase(), W - M, y - 10, 7.2, sansBold, item.level === "high" ? RED : LIGHT);
      y -= height;
      rule(y + 2, 0.4);
      y -= 3;
    }
    y -= 4;
  }

  function recommendations() {
    const items = content.recommendations.slice(0, 6);
    section("Recommended actions", Math.min(items.length, 6) * 42 + 6);
    if (items.length === 0) {
      emptyNote("No recommendations were generated for this period.");
      return;
    }
    items.forEach((item, index) => {
      const lines = wrap(item, 9.4, sans, MAX - 34);
      const height = Math.max(26, lines.length * 13 + 10);
      ensure(height + 6);
      text(String(index + 1).padStart(2, "0"), M, y - 10, 8.5, sansBold, NAVY);
      let yy = y - 10;
      for (const line of lines) {
        text(line, M + 30, yy, 9.4, sans, rgb(0.18, 0.19, 0.22));
        yy -= 13;
      }
      y -= height;
      rule(y + 2, 0.4);
      y -= 4;
    });
    y -= 2;
  }

  function basis() {
    section("Basis of preparation");
    paragraph(
      "This report covers public discussions collected from the communities listed above during the reporting period. Discussion counts are de-duplicated within the workspace; questions are extracted from those discussions; sentiment is an automated classification of tone; competitor mentions are matched against tracked brands. Figures are a point-in-time snapshot and may change as new discussions are collected.",
      8.7,
    );
  }

  function details() {
    const communities = content.topCommunities.slice(0, 5).map((item) => item.community).join(", ") || "-";
    const rows: [string, string][] = [
      ["Reporting period", dateRange],
      ["Communities monitored", communities],
      ["Prepared for", company],
      ["Prepared by", "Community Intel"],
      ["Generated", generated],
    ];
    section("Report details", rows.length * 17 + 8);
    rows.forEach(([label, value]) => {
      ensure(17);
      text(label.toUpperCase(), M, y - 9, 7.2, sansBold, LIGHT);
      text(fit(value, 8.8, sans, MAX - 150), M + 140, y - 9, 8.8, sans, SLATE);
      y -= 17;
    });
  }

  // ---- Cover ------------------------------------------------------------
  text(company.toUpperCase(), M, H - 54, 8.6, sansBold, INK);
  rightText("CONFIDENTIAL", W - M, H - 54, 7.4, sansBold, LIGHT);
  rule(H - 64, 0.8);

  text("MARKET INTELLIGENCE", M, H - 116, 7.8, sansBold, NAVY);
  let titleY = H - 150;
  for (const line of wrap(reportTitle, 27, serifBold)) {
    text(line, M, titleY, 27, serifBold, INK);
    titleY -= 31;
  }
  text(`${periodLabel} Report`, M, titleY - 4, 12.5, sans, SLATE);
  text(dateRange, M, titleY - 22, 9.5, sans, LIGHT);

  rule(H - 300, 0.6);
  text("Prepared for", M, H - 330, 7.6, sansBold, LIGHT);
  text(company, M, H - 346, 11.5, serifBold, INK);
  text("Prepared by", M, H - 374, 7.6, sansBold, LIGHT);
  text("Community Intel", M, H - 390, 11.5, serif, INK);

  rule(72, 0.6);
  text("Confidential - for internal use only", M, 56, 7.4, sans, LIGHT);
  rightText(`Generated ${generated}`, W - M, 56, 7.4, sans, LIGHT);

  // ---- Content ----------------------------------------------------------
  page = pdf.addPage([W, H]);
  header();
  y = H - 58;

  section("Executive summary");
  paragraph(summary);
  metricGrid();
  sentiment();
  themeColumns();
  bars(
    "Most active communities",
    content.topCommunities.map((item) => ({ label: item.community, value: item.count })),
    rgb(0.3, 0.36, 0.44),
  );
  questions();
  competitors();
  opportunities();
  recommendations();
  basis();
  details();

  // ---- Footers ----------------------------------------------------------
  const pages = pdf.getPages();
  pages.forEach((p, index) => {
    if (index === 0) return;
    p.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.5, color: RULE });
    p.drawText(`${company} - Confidential`, { x: M, y: 27, size: 7.2, font: sans, color: LIGHT });
    const label = `Page ${index + 1} of ${pages.length}`;
    p.drawText(label, {
      x: W - M - sansBold.widthOfTextAtSize(label, 7.2),
      y: 27,
      size: 7.2,
      font: sansBold,
      color: LIGHT,
    });
  });

  return pdf.save();
}

function fmtDate(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
