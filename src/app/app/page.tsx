import {
  ArrowRight,
  BellRing,
  Brain,
  MessageSquare,
  Radio,
  Sparkles,
  Target,
  TrendingUp,
  Users2,
} from "lucide-react";
import Link from "next/link";
import { DemoSeedButton } from "@/components/actions";
import { AreaChart, BarList, Donut } from "@/components/charts";
import {
  Badge,
  Card,
  EmptyState,
  MetricCard,
  PageHeader,
  SentimentBadge,
  StatusDot,
} from "@/components/ui";
import { getWorkspace } from "@/lib/auth";
import { relativeTime } from "@/lib/format";
import { dashboardOverview } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const workspace = await getWorkspace();
  const project = workspace.project!;
  const data = await dashboardOverview(project.id);
  const totalSentiment = Object.values(data.sentiment).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={project.industry === "solar" ? "Solar & battery intelligence" : `${project.industry} intelligence`}
        title="What your market is saying"
        description="Every monitored discussion is analysed for questions, intent, competitors and sentiment. Metrics come from stored data — never placeholders."
        actions={
          <>
            <Link href="/app/feed" className="btn-secondary">
              Open live feed <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/app/communities" className="btn-primary">
              <Radio className="h-4 w-4" /> Add a community
            </Link>
          </>
        }
      />

      {data.totals.discussions === 0 ? (
        <EmptyState
          title="Your signal room is empty — add a source or explore with demo data"
          description="Connect a public RSS feed, Reddit subreddit (OAuth required), or import discussions you are permitted to use. Demo data is clearly labelled and can be removed at any time."
          action={
            <div className="flex flex-col items-center gap-3 sm:flex-row">
              <Link href="/app/communities" className="btn-primary">
                Add your first source
              </Link>
              <DemoSeedButton projectId={project.id} className="btn-secondary" />
            </div>
          }
        />
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <MetricCard label="Discussions" value={data.totals.discussions.toLocaleString()} detail={`${data.totals.newToday} in the last 24h`} icon={Users2} />
        <MetricCard label="Questions" value={data.totals.questions.toLocaleString()} detail="Extracted by AI" icon={MessageSquare} tone="cyan" href="/app/questions" />
        <MetricCard label="High-intent" value={data.totals.highOpportunities.toLocaleString()} detail="Opportunity score ≥ 65" icon={Target} tone="violet" href="/app/opportunities" />
        <MetricCard label="Competitor mentions" value={data.totals.competitorMentions.toLocaleString()} detail="Across your watchlist" icon={TrendingUp} tone="warn" href="/app/competitors" />
        <MetricCard label="Active sources" value={data.totals.activeSources.toLocaleString()} detail="Connected & monitoring" icon={Radio} tone="good" href="/app/communities" />
        <MetricCard label="Analysed today" value={data.totals.analyzedToday.toLocaleString()} detail="AI pass completed" icon={Brain} tone="cyan" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="label">Discussion volume</p>
              <p className="mt-1 text-sm text-mist-500">Detected discussions, last 14 days</p>
            </div>
            <Badge tone="violet">
              <span className="h-1.5 w-1.5 rounded-full bg-signal-400" /> Live
            </Badge>
          </div>
          <AreaChart data={data.volume} id="volume" height={180} />
          <div className="mt-4 border-t border-white/[0.06] pt-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="label">Questions extracted</p>
              <span className="text-xs text-mist-600">last 14 days</span>
            </div>
            <AreaChart data={data.questionTrend} id="questions" height={110} color="#a96f22" />
          </div>
        </Card>

        <Card className="p-5">
          <p className="label">Sentiment distribution</p>
          <p className="mb-5 mt-1 text-sm text-mist-500">Across analysed discussions</p>
          <Donut
            total={totalSentiment}
            segments={[
              { label: "positive", value: data.sentiment.positive, color: "#2f6f46" },
              { label: "neutral", value: data.sentiment.neutral, color: "#b9ae9b" },
              { label: "mixed", value: data.sentiment.mixed, color: "#a96f22" },
              { label: "negative", value: data.sentiment.negative, color: "#98382f" },
            ]}
            centerLabel="analysed"
          />
          <div className="mt-6 border-t border-white/[0.06] pt-4">
            <p className="label mb-3">Most active communities</p>
            <BarList items={data.communities} color="#a96f22" emptyLabel="No communities yet" />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="label">Recent AI insights</p>
              <p className="mt-1 text-sm text-mist-500">Discussions with the strongest business signal</p>
            </div>
            <Link href="/app/opportunities" className="text-xs text-signal-300 hover:text-signal-200">
              View all →
            </Link>
          </div>
          <div className="space-y-2">
            {data.recent.length === 0 ? (
              <p className="py-8 text-center text-sm text-mist-600">No analysed discussions yet.</p>
            ) : (
              data.recent.map((item) => (
                <Link
                  key={item.id}
                  href={`/app/feed/${item.id}`}
                  className="block min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.015] p-3.5 transition hover:border-white/[0.12] hover:bg-white/[0.03]"
                >
                  <div className="flex min-w-0 items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-mist-200">{item.title}</p>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-mist-500">{item.summary}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <SentimentBadge sentiment={item.sentiment} />
                        <Badge>{item.category ?? "Uncategorised"}</Badge>
                        <span className="text-[11px] text-mist-600">{item.community ?? "Unknown"} · {relativeTime(item.fetchedAt)}</span>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg border border-signal-500/25 bg-signal-500/10 px-2 py-1 text-xs font-semibold text-signal-300">
                      {item.score ?? 0}
                    </span>
                  </div>
                </Link>
              ))
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="label">Trending questions</p>
              <Link href="/app/questions" className="text-xs text-signal-300 hover:text-signal-200">
                All →
              </Link>
            </div>
            <ul className="space-y-3">
              {data.topClusters.length === 0 ? (
                <li className="py-4 text-sm text-mist-600">Questions will appear after analysis.</li>
              ) : (
                data.topClusters.map((c) => (
                  <li key={c.id} className="border-b border-white/[0.05] pb-3 last:border-0 last:pb-0">
                    <p className="text-[13px] leading-snug text-mist-300">{c.question}</p>
                    <p className="mt-1 text-[11px] text-mist-600">
                      {c.count} similar question{c.count === 1 ? "" : "s"} · {c.category ?? "General"}
                    </p>
                  </li>
                ))
              )}
            </ul>
          </Card>

          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <p className="label">Source health</p>
              <Link href="/app/communities" className="text-xs text-signal-300 hover:text-signal-200">
                Manage →
              </Link>
            </div>
            <ul className="space-y-2.5">
              {data.sourceHealth.length === 0 ? (
                <li className="text-sm text-mist-600">No sources connected.</li>
              ) : (
                data.sourceHealth.map((s) => (
                  <li key={s.id} className="flex items-center gap-2.5 text-xs">
                    <StatusDot status={s.status} />
                    <span className="truncate text-mist-300">{s.name}</span>
                    <span className="ml-auto shrink-0 text-mist-600">
                      {s.lastSyncAt ? relativeTime(s.lastSyncAt) : "never"}
                    </span>
                  </li>
                ))
              )}
            </ul>
            {project.isDemo ? (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-warn/20 bg-warn/[0.05] p-2.5 text-[11px] leading-relaxed text-warn/90">
                <BellRing className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Demo workspace: sample sources are shown with their real integration status.
              </div>
            ) : null}
          </Card>

          <Card className="relative overflow-hidden p-5">
            <div className="absolute -right-8 -top-8 h-28 w-28 rounded-full bg-signal-500/10 blur-2xl" />
            <p className="label">Next best action</p>
            <p className="mt-2 text-sm leading-relaxed text-mist-300">
              {data.totals.highOpportunities > 0
                ? `${data.totals.highOpportunities} high-intent conversations are waiting. Draft a sourced answer in the Response Studio.`
                : "Add a knowledge-base article so the AI can answer customer questions with your own content."}
            </p>
            <Link href={data.totals.highOpportunities > 0 ? "/app/studio" : "/app/knowledge"} className="btn-primary mt-4 w-full">
              <Sparkles className="h-4 w-4" /> {data.totals.highOpportunities > 0 ? "Open Response Studio" : "Add knowledge"}
            </Link>
          </Card>
        </div>
      </div>

      {data.categories.length > 0 ? (
        <Card className="p-5">
          <p className="label mb-4">Most discussed topics</p>
          <BarList items={data.categories.map((c) => ({ name: c.name, count: c.count }))} />
        </Card>
      ) : null}
    </div>
  );
}
