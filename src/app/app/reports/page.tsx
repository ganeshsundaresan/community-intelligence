import { Download, FileText } from "lucide-react";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { ActionButton } from "@/components/actions";
import { Card, PageHeader } from "@/components/ui";
import { getDb } from "@/db";
import { reports } from "@/db/schema";
import { getWorkspace } from "@/lib/auth";
import { formatDate, relativeTime } from "@/lib/format";
import { isReportNoise, type ReportContent } from "@/lib/reports";

export const dynamic = "force-dynamic";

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
  const reportQuestions = content?.topQuestions.filter((q) => !isReportNoise(q.text)) ?? [];
  const reportCompetitors = content?.competitors.filter((c) => c.mentions > 0) ?? [];
  const reportMetrics = content
    ? [
        { label: "New discussions", value: content.metrics.newDiscussions },
        { label: "Questions", value: content.metrics.questions },
        { label: "High-intent", value: content.metrics.highOpportunities },
        { label: "Competitor mentions", value: content.metrics.competitorMentions },
      ]
    : [];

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
            </Card>
          ) : (
            <div className="rounded-lg border border-[#DED8CA] bg-[#FCFBF7] p-6 text-[#1F2328] shadow-[0_1px_2px_rgba(0,0,0,0.05)] sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#D8D2C4] pb-5">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#5B6470]">
                    {workspace.organisation.name}
                  </p>
                  <h2 className="mt-2 font-serif text-[26px] leading-tight text-[#16181C]">
                    {project.name} Market Intelligence Report
                  </h2>
                  <p className="mt-2 text-[11.5px] text-[#5B6470]">
                    {selected.type.charAt(0).toUpperCase() + selected.type.slice(1)} report &middot;{" "}
                    {formatDate(selected.periodStart)} &ndash; {formatDate(selected.periodEnd)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <a
                    href={`/api/reports/${selected.id}/export?format=csv`}
                    className="inline-flex items-center gap-1.5 rounded border border-[#CFC8B8] px-3 py-1.5 text-[11px] font-medium text-[#2A2E34] transition hover:bg-[#F1EDE3]"
                  >
                    <Download className="h-3.5 w-3.5" /> CSV
                  </a>
                  <a
                    href={`/api/reports/${selected.id}/export?format=pdf`}
                    className="inline-flex items-center gap-1.5 rounded border border-[#CFC8B8] px-3 py-1.5 text-[11px] font-medium text-[#2A2E34] transition hover:bg-[#F1EDE3]"
                  >
                    <Download className="h-3.5 w-3.5" /> PDF
                  </a>
                </div>
              </div>

              <p className="mt-5 text-[12.5px] leading-[1.75] text-[#2E333A]">{selected.summary}</p>

              <div className="mt-6 grid grid-cols-2 border-t border-[#D8D2C4] sm:grid-cols-4">
                {reportMetrics.map((metric, index) => (
                  <div
                    key={metric.label}
                    className={`py-4 ${index > 0 ? "sm:border-l sm:border-[#E6E1D6] sm:pl-4" : ""}`}
                  >
                    <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-[#6A7280]">
                      {metric.label}
                    </p>
                    <p className="mt-1 font-serif text-[24px] leading-none text-[#16181C]">{metric.value}</p>
                  </div>
                ))}
              </div>

              <div className="mt-7 grid gap-7 sm:grid-cols-2">
                <section>
                  <h3 className="border-b border-[#D8D2C4] pb-1.5 font-serif text-[16px] text-[#16181C]">
                    Most frequent questions
                  </h3>
                  {reportQuestions.length === 0 ? (
                    <p className="mt-2 text-[12px] text-[#6A7280]">No questions in this period.</p>
                  ) : (
                    <ol className="mt-2.5 space-y-2">
                      {reportQuestions.map((q, index) => (
                        <li
                          key={`${q.text}-${index}`}
                          className="flex gap-2.5 text-[12px] leading-snug text-[#2E333A]"
                        >
                          <span className="w-5 shrink-0 text-[10px] font-semibold text-[#8A8F98]">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <span>
                            {q.text}
                            <span className="ml-1 text-[#8A8F98]">({q.count})</span>
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>

                <section>
                  <h3 className="border-b border-[#D8D2C4] pb-1.5 font-serif text-[16px] text-[#16181C]">
                    Trending topics
                  </h3>
                  {content.trendingTopics.length === 0 ? (
                    <p className="mt-2 text-[12px] text-[#6A7280]">No topics in this period.</p>
                  ) : (
                    <ul className="mt-2.5 space-y-1.5">
                      {content.trendingTopics.slice(0, 8).map((topic) => (
                        <li
                          key={topic.topic}
                          className="flex justify-between gap-3 border-b border-[#ECE7DC] pb-1.5 text-[12px] text-[#2E333A]"
                        >
                          <span>{topic.topic}</span>
                          <span className="text-[#6A7280]">{topic.count}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <h3 className="mt-6 border-b border-[#D8D2C4] pb-1.5 font-serif text-[16px] text-[#16181C]">
                    Competitor mentions
                  </h3>
                  {reportCompetitors.length === 0 ? (
                    <p className="mt-2 text-[12px] text-[#6A7280]">No competitor mentions in this period.</p>
                  ) : (
                    <ul className="mt-2.5 space-y-1.5">
                      {reportCompetitors.map((competitor) => (
                        <li
                          key={competitor.name}
                          className="flex justify-between gap-3 border-b border-[#ECE7DC] pb-1.5 text-[12px] text-[#2E333A]"
                        >
                          <span>{competitor.name}</span>
                          <span className="text-[#6A7280]">
                            {competitor.mentions} mentions &middot; {competitor.negative} negative
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              <section className="mt-7">
                <h3 className="border-b border-[#D8D2C4] pb-1.5 font-serif text-[16px] text-[#16181C]">
                  Recommended actions
                </h3>
                {content.recommendations.length === 0 ? (
                  <p className="mt-2 text-[12px] text-[#6A7280]">No recommendations in this period.</p>
                ) : (
                  <ol className="mt-2.5 space-y-2">
                    {content.recommendations.map((recommendation, index) => (
                      <li
                        key={index}
                        className="flex gap-3 text-[12px] leading-relaxed text-[#2E333A]"
                      >
                        <span className="font-serif text-[13px] text-[#8A8F98]">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span>{recommendation}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <div className="mt-7 border-t border-[#D8D2C4] pt-3 text-[10px] text-[#8A8F98]">
                Prepared for {workspace.organisation.name} by Community Intel &middot; Confidential
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
