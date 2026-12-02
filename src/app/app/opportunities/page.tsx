import { ArrowUpRight, CheckCircle2, Filter, Target, Zap } from "lucide-react";
import Link from "next/link";
import { ActionButton, StatusSelect } from "@/components/actions";
import { ScoreRing } from "@/components/charts";
import {
  Badge,
  Card,
  EmptyState,
  LevelBadge,
  PageHeader,
  SentimentBadge,
} from "@/components/ui";
import { getWorkspace } from "@/lib/auth";
import { relativeTime, truncate } from "@/lib/format";
import { opportunityList } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function OpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ level?: string }>;
}) {
  const params = await searchParams;
  const workspace = await getWorkspace();
  const project = workspace.project!;
  const items = await opportunityList(project.id, params.level);
  const high = items.filter((i) => i.level === "high").length;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Revenue signals"
        title="Business opportunities"
        description="Threads where someone is actively looking for help, a quote or a recommendation. Each score comes with the reasons behind it — review before engaging."
        actions={
          <>
            <Badge tone="violet">{high} high intent</Badge>
            <Badge>{items.length} total</Badge>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        {["", "high", "medium", "low"].map((level) => (
          <Link
            key={level || "all"}
            href={level ? `/app/opportunities?level=${level}` : "/app/opportunities"}
            className={`badge ${
              (params.level ?? "") === level
                ? "border-signal-500/40 bg-signal-500/15 text-signal-200"
                : "border-white/10 bg-white/[0.03] text-mist-400 hover:text-mist-200"
            }`}
          >
            <Filter className="h-3 w-3" /> {level ? `${level} intent` : "All levels"}
          </Link>
        ))}
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="No opportunities detected yet"
          description="Once analysed discussions contain buying signals — requests for quotes, installer recommendations or product comparisons — they appear here with an explanation."
          action={
            <Link href="/app/communities" className="btn-primary">
              Connect a community
            </Link>
          }
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {items.map((o) => (
            <Card key={o.id} hover className="flex flex-col p-5">
              <div className="flex items-start gap-3">
                <ScoreRing score={o.score} size={46} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <LevelBadge level={o.level} />
                    <SentimentBadge sentiment={o.sentiment} />
                    {o.product ? <Badge>{o.product}</Badge> : null}
                  </div>
                  <h3 className="mt-1.5 text-[15px] font-medium leading-snug text-mist-100">{o.title}</h3>
                  <p className="mt-1 text-[11px] text-mist-600">
                    {o.community ?? "Unknown community"} · detected {relativeTime(o.createdAt)}
                  </p>
                </div>
              </div>

              <p className="mt-3 text-[13px] leading-relaxed text-mist-400">{truncate(o.summary ?? "", 240)}</p>

              <div className="mt-3 rounded-xl border border-white/[0.06] bg-ink-950/40 p-3">
                <p className="mb-1.5 text-[10px] uppercase tracking-[0.14em] text-mist-600">Why this scored {o.score}</p>
                <ul className="space-y-1">
                  {o.reasons.map((r) => (
                    <li key={r} className="flex gap-1.5 text-xs leading-relaxed text-mist-400">
                      <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-signal-400" />
                      {r}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-3 flex items-start gap-2 rounded-lg border border-warn/25 bg-warn/[0.06] px-3 py-2 text-xs text-mist-300">
                <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
                <span><span className="font-medium text-warn">Next:</span> {o.nextAction}</span>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
                <ActionButton
                  endpoint="/api/responses"
                  body={{ discussionId: o.discussionId, style: "helpful" }}
                  label="Draft reply"
                  pendingLabel="Drafting…"
                  className="btn-primary px-3 py-1.5 text-xs"
                  icon={<Target className="h-3.5 w-3.5" />}
                />
                <Link href={o.url} target="_blank" rel="noopener noreferrer nofollow" className="btn-ghost px-3 py-1.5 text-xs">
                  Original <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
                <StatusSelect
                  endpoint={`/api/opportunities/${o.id}`}
                  value={o.status}
                  options={[
                    { value: "new", label: "New" },
                    { value: "actioned", label: "Actioned" },
                    { value: "dismissed", label: "Dismissed" },
                  ]}
                  className="ml-auto"
                />
              </div>
            </Card>
          ))}
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-mist-600">
        Opportunity scores are decision support, not certainty. The platform never identifies anonymous users and never contacts anyone on your behalf.
      </p>
    </div>
  );
}
