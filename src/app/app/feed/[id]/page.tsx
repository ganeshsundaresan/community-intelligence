import { desc, eq } from "drizzle-orm";
import { ArrowLeft, ArrowUpRight, ExternalLink, MessageSquare, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ScoreRing } from "@/components/charts";
import {
  AiEngineBadge,
  Badge,
  Card,
  LevelBadge,
  PageHeader,
  PriorityBadge,
  SentimentBadge,
  SourceIcon,
} from "@/components/ui";
import { getDb } from "@/db";
import { opportunities, questions, sources } from "@/db/schema";
import { getWorkspace } from "@/lib/auth";
import { formatDateTime, relativeTime } from "@/lib/format";
import { commentsForDiscussion } from "@/lib/queries";
import { requireDiscussion } from "@/lib/tenant";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Discussion detail" };

export default async function DiscussionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const workspace = await getWorkspace();
  if (!workspace.project) notFound();

  let data;
  try {
    const user = { id: workspace.user.id };
    data = await requireDiscussion(id, user.id);
  } catch {
    notFound();
  }

  const db = getDb();
  const [sourceRow, commentRows, questionRows, opportunityRow] = await Promise.all([
    db.select().from(sources).where(eq(sources.id, data.discussion.sourceId)).limit(1),
    commentsForDiscussion(id),
    db
      .select()
      .from(questions)
      .where(eq(questions.discussionId, id))
      .orderBy(desc(questions.priority), desc(questions.detectedAt)),
    db.select().from(opportunities).where(eq(opportunities.discussionId, id)).limit(1),
  ]);
  const source = sourceRow[0];
  const opportunity = opportunityRow[0];
  const d = data.discussion;

  return (
    <div className="space-y-5">
      <Link href="/app/feed" className="inline-flex items-center gap-1.5 text-xs text-mist-500 hover:text-mist-200">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to live feed
      </Link>

      <PageHeader
        eyebrow={`${d.community ?? "Community"} · ${source?.name ?? "Source"}`}
        title={d.title}
        description={`Published ${formatDateTime(d.publishedAt)} · fetched ${relativeTime(d.fetchedAt)}`}
        actions={
          <Link href={d.url} target="_blank" rel="noopener noreferrer nofollow" className="btn-secondary px-3 py-2 text-xs">
            Open original <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <SourceIcon type={source?.type ?? "rss"} />
        <SentimentBadge sentiment={d.sentiment} />
        {d.category ? <Badge>{d.category}</Badge> : null}
        {d.urgency ? <PriorityBadge value={d.urgency} /> : null}
        {d.isQuestion ? <Badge tone="cyan">Question detected</Badge> : null}
        <AiEngineBadge engine={d.aiEngine} />
        {d.aiEngine === "heuristic" ? <Badge tone="warn">Offline engine</Badge> : null}
        {opportunity ? <LevelBadge level={opportunity.level} /> : null}
        <span className="ml-auto text-[11px] text-mist-600">{commentRows.length} comments stored</span>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card className="p-5">
            <div className="mb-4 flex items-start justify-between gap-4">
              <p className="label">Discussion</p>
              {typeof d.opportunityScore === "number" ? <ScoreRing score={d.opportunityScore} /> : null}
            </div>
            <p className="whitespace-pre-line text-sm leading-relaxed text-mist-300">
              {d.body || "This item had no body text — open the original thread for context."}
            </p>
            <p className="mt-4 border-t border-white/[0.055] pt-3 text-[11px] text-mist-600">
              Author: {d.author ?? "unknown (public post)"} · Link posts and comments are stored as published by the source.
            </p>
          </Card>

          <Card className="p-5">
            <p className="label mb-4">Comments collected ({commentRows.length})</p>
            {commentRows.length === 0 ? (
              <p className="py-4 text-sm text-mist-600">No comments were available for this discussion.</p>
            ) : (
              <ul className="space-y-3">
                {commentRows.map((c) => (
                  <li key={c.id} className="rounded-xl border border-white/[0.055] bg-white/[0.015] p-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-mist-400">{c.author ?? "anonymous"}</span>
                      <SentimentBadge sentiment={c.sentiment} />
                      {c.isQuestion ? <Badge tone="cyan">question</Badge> : null}
                      <span className="ml-auto text-[10px] text-mist-600">{relativeTime(c.publishedAt)}</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-mist-400">{c.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <p className="label mb-2 flex items-center gap-1.5">
              <Sparkles className="h-3 w-3 text-signal-400" /> AI summary
            </p>
            <p className="text-[13px] leading-relaxed text-mist-300">
              {d.summary ?? "Not analysed yet. The worker will pick this up on the next tick."}
            </p>
            {d.recommendedAction ? (
              <p className="mt-3 rounded-lg border border-warn/25 bg-warn/[0.06] px-3 py-2 text-[11px] leading-relaxed text-mist-300">
                <span className="font-medium text-warn">Next:</span> {d.recommendedAction}
              </p>
            ) : null}
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.055] pt-3 text-[11px]">
              <div><dt className="text-mist-600">Relevance</dt><dd className="mt-0.5 text-mist-300">{d.relevance != null ? `${Math.round(d.relevance * 100)}%` : "—"}</dd></div>
              <div><dt className="text-mist-600">Purchase intent</dt><dd className="mt-0.5 text-mist-300">{d.purchaseIntent != null ? `${Math.round(d.purchaseIntent * 100)}%` : "—"}</dd></div>
              <div><dt className="text-mist-600">Urgency</dt><dd className="mt-0.5 capitalize text-mist-300">{d.urgency ?? "—"}</dd></div>
              <div><dt className="text-mist-600">Sentiment score</dt><dd className="mt-0.5 text-mist-300">{d.sentimentScore != null ? d.sentimentScore.toFixed(2) : "—"}</dd></div>
            </dl>
          </Card>

          <Card className="p-5">
            <p className="label mb-3">Extracted questions ({questionRows.length})</p>
            {questionRows.length === 0 ? (
              <p className="text-xs text-mist-600">No customer questions detected in this thread.</p>
            ) : (
              <ul className="space-y-3">
                {questionRows.map((q) => (
                  <li key={q.id} className="border-b border-white/[0.055] pb-3 last:border-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <PriorityBadge value={q.priority} />
                      {q.noReliableAnswer ? <Badge tone="warn">no KB answer</Badge> : <Badge tone="good">KB sourced</Badge>}
                    </div>
                    <p className="mt-1.5 text-[13px] leading-snug text-mist-300">{q.text}</p>
                    {q.aiAnswer ? <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-mist-500">{q.aiAnswer}</p> : null}
                  </li>
                ))}
              </ul>
            )}
            {questionRows.length > 0 ? (
              <Link href="/app/questions" className="mt-3 inline-flex items-center gap-1 text-[11px] text-signal-300 hover:text-signal-200">
                Open questions dashboard <ArrowUpRight className="h-3 w-3" />
              </Link>
            ) : null}
          </Card>

          {opportunity ? (
            <Card className="p-3.5 text-xs text-mist-600">
              <MessageSquare className="mr-1 inline h-3 w-3" /> Opportunity score {opportunity.score}/100 ({opportunity.level})
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
