import { ArrowUpRight, Filter, Radio, Search } from "lucide-react";
import Link from "next/link";
import { DemoSeedButton } from "@/components/actions";
import { ScoreRing } from "@/components/charts";
import { RefreshButton } from "@/components/refresh";
import {
  Badge,
  Card,
  EmptyState,
  PageHeader,
  SentimentBadge,
  SourceIcon,
} from "@/components/ui";
import { getWorkspace } from "@/lib/auth";
import { relativeTime, truncate } from "@/lib/format";
import { feedData } from "@/lib/queries";
import { getDb } from "@/db";
import { competitors, sources } from "@/db/schema";
import { and, eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

type Params = {
  sentiment?: string;
  minScore?: string;
  sourceId?: string;
  competitor?: string;
  q?: string;
  highlight?: string;
};

export default async function FeedPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const workspace = await getWorkspace();
  const project = workspace.project!;
  const sourceRows = await getDb()
    .select({ id: sources.id, name: sources.name, lastSyncAt: sources.lastSyncAt })
    .from(sources)
    .where(eq(sources.projectId, project.id));
  const lastChecked = sourceRows.reduce<Date | null>(
    (latest, source) =>
      source.lastSyncAt && (!latest || source.lastSyncAt > latest) ? source.lastSyncAt : latest,
    null,
  );

  const competitor = params.competitor
    ? (
        await getDb()
          .select({ id: competitors.id, name: competitors.name })
          .from(competitors)
          .where(and(eq(competitors.id, params.competitor), eq(competitors.projectId, project.id)))
          .limit(1)
      )[0]
    : null;
  const minScore = params.minScore ? Number(params.minScore) : undefined;
  const items = await feedData(project.id, {
    sentiment: params.sentiment,
    minScore: Number.isFinite(minScore) ? minScore : undefined,
    sourceId: params.sourceId,
    competitorId: competitor?.id,
    search: params.q,
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Live feed"
        actions={
          <>
            <Badge tone="violet">
              <Radio className="h-3 w-3" /> {items.length} threads
            </Badge>
            <span className="text-[11px] text-mist-600">
              Checked {lastChecked ? relativeTime(lastChecked) : "not yet"}
              {items[0] ? ` · latest post ${relativeTime(items[0].fetchedAt)}` : ""}
            </span>
            {competitor ? (
              <Link
                href="/app/feed"
                className="badge border-[#FF4500]/30 bg-[#FF4500]/10 text-[#FF6A33]"
              >
                Mentions of {competitor.name} · clear
              </Link>
            ) : null}
            <RefreshButton projectId={project.id} />
          </>
        }
      />

      {competitor ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FF4500]/25 bg-[#FF4500]/[0.06] px-3.5 py-2.5 text-xs text-mist-300">
          <span>
            Showing only threads that mention <strong>{competitor.name}</strong>. New unrelated posts are hidden.
          </span>
          <Link href="/app/feed" className="text-signal-300 hover:text-signal-200">
            Show all threads
          </Link>
        </div>
      ) : null}

      <Card className="p-3">
        <form className="flex flex-col gap-2 sm:flex-row sm:items-center" method="get">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-600" />
            <input
              name="q"
              defaultValue={params.q ?? ""}
              placeholder="Search titles and content…"
              className="input py-2 pl-9"
            />
          </div>
          <select name="sentiment" defaultValue={params.sentiment ?? ""} className="input py-2 sm:w-40" aria-label="Sentiment">
            <option value="">All sentiment</option>
            <option value="positive">Positive</option>
            <option value="neutral">Neutral</option>
            <option value="mixed">Mixed</option>
            <option value="negative">Negative</option>
          </select>
          <select name="minScore" defaultValue={params.minScore ?? ""} className="input py-2 sm:w-44" aria-label="Minimum opportunity score">
            <option value="">Any score</option>
            <option value="40">Medium+ opportunity</option>
            <option value="65">High opportunity</option>
          </select>
          <select name="sourceId" defaultValue={params.sourceId ?? ""} className="input py-2 sm:w-48" aria-label="Source">
            <option value="">All sources</option>
            {sourceRows.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button type="submit" className="btn-secondary py-2">
            <Filter className="h-4 w-4" /> Apply
          </button>
        </form>
      </Card>

      {items.length === 0 ? (
        <EmptyState
          title="No discussions match these filters"
          description="Connect a source, adjust the filters, or load clearly-labelled sample data to explore the workflow."
          action={<DemoSeedButton projectId={project.id} />}
        />
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <Card
              key={item.id}
              hover
              className={params.highlight === item.id ? "border-signal-500/40 p-4" : "p-4"}
            >
              <div className="flex gap-3.5">
                <SourceIcon type={item.sourceType} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-mist-600">
                    <span className="font-medium text-mist-400">{item.community ?? item.sourceName}</span>
                    <span>·</span>
                    <span>{relativeTime(item.fetchedAt)}</span>
                  </div>
                  <h3 className="mt-1 text-[15px] font-medium leading-snug text-mist-100">
                    <Link href={`/app/feed/${item.id}`} className="transition hover:text-signal-200">
                      {item.title}
                    </Link>
                  </h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-mist-500">{truncate(item.summary ?? item.body, 260)}</p>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <SentimentBadge sentiment={item.sentiment} />
                    {item.category ? <Badge>{item.category.split(",")[0].trim()}</Badge> : null}
                    {item.topics
                      .filter((t) => t !== item.category)
                      .slice(0, 2)
                      .map((t) => (
                        <Badge key={t}>{t.split(",")[0].trim()}</Badge>
                      ))}
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end justify-between gap-3">
                  {typeof item.opportunityScore === "number" && item.analysedAt ? (
                    <ScoreRing score={item.opportunityScore} />
                  ) : null}
                  <Link
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1 text-[11px] text-signal-300 transition hover:text-signal-200"
                  >
                    Original <ArrowUpRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

    </div>
  );
}
