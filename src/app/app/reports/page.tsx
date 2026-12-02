import { Download, FileText, Sparkles } from "lucide-react";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { ActionButton } from "@/components/actions";
import { Badge, Card, PageHeader } from "@/components/ui";
import { getDb } from "@/db";
import { reports } from "@/db/schema";
import { getWorkspace } from "@/lib/auth";
import { formatDate, relativeTime } from "@/lib/format";
import type { ReportContent } from "@/lib/reports";

export const dynamic = "force-dynamic";

const TYPE_TONE = { daily: "cyan", weekly: "violet", monthly: "warn" } as const;

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const params = await searchParams;
  const workspace = await getWorkspace();
  const project = workspace.project!;
  const rows = await getDb()
    .select()
    .from(reports)
    .where(eq(reports.projectId, project.id))
    .orderBy(reports.createdAt);
  const selected = params.id ? rows.find((r) => r.id === params.id) ?? rows[rows.length - 1] : rows[rows.length - 1];
  const content = selected ? (selected.content as unknown as ReportContent) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Scheduled intelligence"
        title="Industry reports"
        description="Rolling daily, weekly and monthly briefings built from stored discussions. Export to CSV or PDF for your team."
        actions={
          <>
            <ActionButton
              endpoint="/api/reports"
              body={{ type: "daily", force: true, projectId: project.id }}
              label="Generate daily"
              pendingLabel="Building…"
              className="btn-secondary px-3 py-2 text-xs"
            />
            <ActionButton
              endpoint="/api/reports"
              body={{ type: "weekly", force: true, projectId: project.id }}
              label="Generate weekly"
              pendingLabel="Building…"
              className="btn-primary px-3 py-2 text-xs"
            />
            <ActionButton
              endpoint="/api/reports"
              body={{ type: "monthly", force: true, projectId: project.id }}
              label="Generate monthly"
              pendingLabel="Building…"
              className="btn-secondary px-3 py-2 text-xs"
            />
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-4">
        <Card className="p-3 xl:col-span-1">
          <p className="label mb-3 px-2 pt-1">Report history</p>
          {rows.length === 0 ? (
            <p className="px-2 pb-3 text-xs text-mist-600">No reports yet. Generate one or wait for the daily schedule.</p>
          ) : (
            <ul className="space-y-1">
              {[...rows].reverse().map((r) => (
                <li key={r.id}>
                  <Link
                    href={`/app/reports?id=${r.id}`}
                    className={`block rounded-lg px-2.5 py-2 transition ${
                      selected?.id === r.id ? "bg-signal-500/10 text-mist-100" : "text-mist-400 hover:bg-white/[0.04]"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium capitalize">{r.type} report</span>
                      <span className="text-[10px] text-mist-600">{relativeTime(r.createdAt)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-mist-600">
                      {formatDate(r.periodStart)} – {formatDate(r.periodEnd)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-4 xl:col-span-3">
          {!selected || !content ? (
            <Card className="flex flex-col items-center px-6 py-16 text-center">
              <FileText className="mb-3 h-8 w-8 text-mist-600" />
              <p className="text-sm font-medium text-mist-200">No report selected</p>
              <p className="mt-1 max-w-sm text-xs text-mist-500">
                Generate a report to summarise the latest signals. Reports only use data already stored in this workspace.
              </p>
            </Card>
          ) : (
            <>
              <Card className="p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge tone={TYPE_TONE[selected.type]}>{selected.type}</Badge>
                      <Badge>{selected.engine === "openai" ? "AI written" : "Template written"}</Badge>
                    </div>
                    <h2 className="mt-2 text-xl font-semibold text-mist-100">
                      {formatDate(selected.periodStart)} – {formatDate(selected.periodEnd)}
                    </h2>
                    <p className="mt-1 text-xs text-mist-600">Generated {relativeTime(selected.createdAt)}</p>
                  </div>
                  <div className="flex gap-2">
                    <a href={`/api/reports/${selected.id}/export?format=csv`} className="btn-secondary px-3 py-2 text-xs">
                      <Download className="h-3.5 w-3.5" /> CSV
                    </a>
                    <a href={`/api/reports/${selected.id}/export?format=pdf`} className="btn-secondary px-3 py-2 text-xs">
                      <Download className="h-3.5 w-3.5" /> PDF
                    </a>
                  </div>
                </div>

                <div className="mt-5 flex gap-3 rounded-xl border border-signal-500/15 bg-signal-500/[0.05] p-4">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-signal-400" />
                  <p className="text-[13px] leading-relaxed text-mist-300">{selected.summary}</p>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { label: "New discussions", value: content.metrics.newDiscussions },
                    { label: "Questions", value: content.metrics.questions },
                    { label: "High-intent", value: content.metrics.highOpportunities },
                    { label: "Competitor mentions", value: content.metrics.competitorMentions },
                  ].map((m) => (
                    <div key={m.label} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                      <p className="text-[10px] uppercase tracking-wider text-mist-600">{m.label}</p>
                      <p className="mt-1 text-xl font-semibold text-mist-100">{m.value}</p>
                    </div>
                  ))}
                </div>
              </Card>

              <div className="grid gap-4 md:grid-cols-2">
                <Card className="p-5">
                  <p className="label mb-3">Most frequent questions</p>
                  {content.topQuestions.length === 0 ? (
                    <p className="text-xs text-mist-600">No questions in this period.</p>
                  ) : (
                    <ol className="space-y-2.5">
                      {content.topQuestions.map((q, i) => (
                        <li key={`${q.text}-${i}`} className="flex gap-2.5 text-[13px] leading-snug text-mist-300">
                          <span className="font-mono text-[11px] text-mist-600">{String(i + 1).padStart(2, "0")}</span>
                          <span>
                            {q.text}
                            <span className="ml-1.5 text-[11px] text-mist-600">×{q.count}</span>
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </Card>

                <Card className="p-5">
                  <p className="label mb-3">Trending topics</p>
                  {content.trendingTopics.length === 0 ? (
                    <p className="text-xs text-mist-600">No topics in this period.</p>
                  ) : (
                    <ul className="flex flex-wrap gap-1.5">
                      {content.trendingTopics.map((t) => (
                        <li key={t.topic}>
                          <Badge tone="cyan">{t.topic} · {t.count}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="label mb-3 mt-5">Competitor mentions</p>
                  {content.competitors.filter((c) => c.mentions > 0).length === 0 ? (
                    <p className="text-xs text-mist-600">No competitor mentions in this period.</p>
                  ) : (
                    <ul className="space-y-1.5 text-[13px] text-mist-300">
                      {content.competitors
                        .filter((c) => c.mentions > 0)
                        .map((c) => (
                          <li key={c.name} className="flex justify-between gap-3">
                            <span>{c.name}</span>
                            <span className="text-mist-500">
                              {c.mentions} · {c.negative} negative
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </Card>

                <Card className="p-5 md:col-span-2">
                  <p className="label mb-3">Recommendations</p>
                  <ol className="space-y-2">
                    {content.recommendations.map((r, i) => (
                      <li key={i} className="flex gap-2.5 rounded-lg border border-white/[0.05] bg-white/[0.02] px-3 py-2 text-[13px] leading-relaxed text-mist-300">
                        <span className="font-mono text-[11px] text-signal-400">{i + 1}</span>
                        {r}
                      </li>
                    ))}
                  </ol>
                </Card>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
