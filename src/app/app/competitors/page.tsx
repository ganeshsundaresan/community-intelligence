import { ArrowUpRight, Minus, ThumbsDown, ThumbsUp, Trophy } from "lucide-react";
import Link from "next/link";
import { CompetitorForm } from "@/components/forms";
import { ActionButton } from "@/components/actions";
import { RefreshButton } from "@/components/refresh";
import { Badge, Card, EmptyState, PageHeader, SentimentBadge } from "@/components/ui";
import { getWorkspace } from "@/lib/auth";
import { relativeTime, truncate } from "@/lib/format";
import { competitorList } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function CompetitorsPage() {
  const workspace = await getWorkspace();
  const project = workspace.project!;
  const { competitors, recent } = await competitorList(project.id);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Competitors"
        actions={
          <>
            <Badge tone="violet"><Trophy className="h-3 w-3" /> {competitors.length}</Badge>
            <RefreshButton projectId={project.id} />
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {competitors.length === 0 ? (
            <EmptyState
              title="No competitors tracked yet"
              description="Add the brands and product names your buyers compare you against. Mentions in monitored discussions are then tagged automatically."
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {competitors.map((c) => {
                const total = c.mentions || 0;
                const negPct = total ? Math.round((c.negative / total) * 100) : 0;
                const posPct = total ? Math.round((c.positive / total) * 100) : 0;
                return (
                  <Card key={c.id} hover className="p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/app/feed?competitor=${c.id}`}
                            className="truncate text-sm font-medium text-mist-100 transition hover:text-signal-200"
                          >
                            {c.name}
                          </Link>
                          {c.isAuto ? <Badge tone="cyan">Auto</Badge> : null}
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-mist-600">
                          {c.aliases.length ? c.aliases.join(" · ") : c.isAuto ? "Found in recent threads" : "No aliases"}
                        </p>
                      </div>
                      <span className="shrink-0 text-right">
                        <span className="block text-2xl font-semibold tabular-nums text-mist-100">{total}</span>
                        <span className="text-[10px] uppercase tracking-wider text-mist-600">mentions</span>
                      </span>
                    </div>

                    <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-white/[0.06]">
                      <div className="bg-good/80" style={{ width: `${posPct}%` }} />
                      <div className="bg-bad/80" style={{ width: `${negPct}%` }} />
                    </div>
                    <div className="mt-2 flex items-center gap-3 text-[11px] text-mist-600">
                      <span className="flex items-center gap-1"><ThumbsUp className="h-3 w-3 text-good" /> {c.positive} positive</span>
                      <span className="flex items-center gap-1"><ThumbsDown className="h-3 w-3 text-bad" /> {c.negative} negative</span>
                      <span className="flex items-center gap-1"><Minus className="h-3 w-3" /> {total - c.positive - c.negative} neutral</span>
                    </div>

                    <div className="mt-4 flex items-center gap-2">
                      {c.website ? (
                        <Link href={c.website} target="_blank" rel="noopener noreferrer nofollow" className="btn-secondary px-3 py-1.5 text-xs">
                          Website <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      ) : null}
                      <Link
                        href={`/app/feed?competitor=${c.id}`}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        View feed
                      </Link>
                      <ActionButton
                        endpoint={`/api/competitors/${c.id}`}
                        method="DELETE"
                        label="Remove"
                        pendingLabel="Removing…"
                        className="btn-ghost ml-auto px-3 py-1.5 text-xs"
                        confirmText={`Stop tracking ${c.name}? Existing mentions will be removed.`}
                      />
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          <Card className="p-5">
            <p className="label mb-4">Recent mentions</p>
            {recent.length === 0 ? (
              <p className="py-6 text-sm text-mist-600">No competitor mentions detected yet. Mentions appear after discussions are analysed.</p>
            ) : (
              <ul className="space-y-3">
                {recent.map((m) => (
                  <li key={m.id} className="border-b border-white/[0.055] pb-3 last:border-0 last:pb-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-mist-300">{m.competitorName}</span>
                      <SentimentBadge sentiment={m.sentiment} />
                      <span className="ml-auto text-[11px] text-mist-600">{relativeTime(m.createdAt)}</span>
                    </div>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-mist-400">{truncate(m.context, 220)}</p>
                    <Link
                      href={m.discussionUrl}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="mt-1 inline-flex items-center gap-1 text-[11px] text-signal-300 hover:text-signal-200"
                    >
                      {truncate(m.discussionTitle, 80)} <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <p className="label mb-3">Add a competitor</p>
            <CompetitorForm projectId={project.id} />
          </Card>
        </div>
      </div>
    </div>
  );
}
