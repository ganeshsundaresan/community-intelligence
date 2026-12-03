import { ArrowUpRight, BookOpen, Filter, MessageSquare, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { ActionButton, StatusSelect } from "@/components/actions";
import {
  Badge,
  Card,
  EmptyState,
  PageHeader,
  PriorityBadge,
  SourceIcon,
} from "@/components/ui";
import { RefreshButton } from "@/components/refresh";
import { LEAD_TABS, SectionTabs } from "@/components/section-tabs";
import { getWorkspace } from "@/lib/auth";
import { relativeTime, truncate } from "@/lib/format";
import { questionList } from "@/lib/queries";

export const dynamic = "force-dynamic";

type Params = { status?: string; priority?: string; q?: string };

export default async function QuestionsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const workspace = await getWorkspace();
  const project = workspace.project!;
  const items = await questionList(project.id, {
    status: params.status,
    priority: params.priority,
    search: params.q,
  });

  const high = items.filter((q) => q.priority === "high").length;
  const unanswered = items.filter((q) => q.noReliableAnswer).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customer questions"
        actions={
          <>
            <Badge tone="violet">{items.length} shown</Badge>
            <Badge tone={high > 0 ? "bad" : "neutral"}>{high} high priority</Badge>
            <Badge tone={unanswered > 0 ? "warn" : "good"}>{unanswered} need knowledge</Badge>
            <RefreshButton projectId={project.id} />
          </>
        }
      />

      <SectionTabs tabs={LEAD_TABS} />

      <Card className="p-3">
        <form method="get" className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mist-600" />
            <input name="q" defaultValue={params.q ?? ""} placeholder="Search questions…" className="input py-2 pl-9" />
          </div>
          <select name="priority" defaultValue={params.priority ?? ""} className="input py-2 sm:w-40" aria-label="Priority">
            <option value="">All priorities</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select name="status" defaultValue={params.status ?? ""} className="input py-2 sm:w-40" aria-label="Status">
            <option value="">All statuses</option>
            <option value="new">New</option>
            <option value="reviewed">Reviewed</option>
            <option value="answered">Answered</option>
            <option value="archived">Archived</option>
          </select>
          <button className="btn-secondary py-2" type="submit">
            <Filter className="h-4 w-4" /> Apply
          </button>
        </form>
      </Card>

      {items.length === 0 ? (
        <EmptyState
          title="No questions extracted yet"
          description="Questions are extracted automatically from analysed discussions. Add a source or load the labelled demo workspace to see this workflow."
          action={
            <Link href="/app/communities" className="btn-primary">
              Connect a source
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {items.map((q) => (
            <Card key={q.id} hover className="p-4 sm:p-5">
              <div className="flex items-start gap-3.5">
                <SourceIcon type={q.sourceType} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <PriorityBadge value={q.priority} />
                    {q.category ? <Badge>{q.category.split(",")[0].trim()}</Badge> : null}
                    {q.clusterCount && q.clusterCount > 1 ? (
                      <Badge tone="cyan">{q.clusterCount} similar</Badge>
                    ) : null}
                    {q.noReliableAnswer ? (
                      <Badge tone="warn">No reliable KB answer</Badge>
                    ) : (
                      <Badge tone="good">KB-sourced</Badge>
                    )}
                    <span className="ml-auto text-[11px] text-mist-600">{relativeTime(q.detectedAt)}</span>
                  </div>

                  <h3 className="mt-2 text-[15px] font-medium leading-snug text-mist-100">{q.text}</h3>
                  <p className="mt-1 text-[11px] text-mist-600">
                    {q.community ?? "Unknown community"} · from “{truncate(q.discussionTitle, 90)}”
                  </p>

                  {q.aiAnswer ? (
                    <div className="mt-3 rounded-xl border border-white/[0.06] bg-ink-950/40 p-3.5">
                      <div className="mb-1.5 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-signal-300">
                        <Sparkles className="h-3 w-3" /> Drafted answer
                      </div>
                      <p className="whitespace-pre-line text-[13px] leading-relaxed text-mist-300">
                        {truncate(q.aiAnswer, 420)}
                      </p>
                      {q.answerSources?.length ? (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {q.answerSources.slice(0, 3).map((s, i) => (
                            <a
                              key={`${s.documentId}-${i}`}
                              href={s.url ?? "#"}
                              target={s.url ? "_blank" : undefined}
                              rel="noopener noreferrer"
                              className="badge border-white/10 bg-white/[0.03] text-mist-400 hover:text-mist-200"
                            >
                              <BookOpen className="h-2.5 w-2.5" /> {truncate(s.title, 42)}
                            </a>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <p className="mt-3 rounded-xl border border-warn/15 bg-warn/[0.04] px-3.5 py-2.5 text-xs text-warn/90">
                      No knowledge-base article matched closely enough. Add the relevant content rather than guessing.
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <ActionButton
                      endpoint={`/api/questions/${q.id}/answer`}
                      label="Regenerate answer"
                      pendingLabel="Searching knowledge…"
                      className="btn-secondary px-3 py-1.5 text-xs"
                    />
                    <ActionButton
                      endpoint="/api/responses"
                      body={{ questionId: q.id, style: "helpful" }}
                      label="Draft a reply"
                      pendingLabel="Drafting…"
                      className="btn-secondary px-3 py-1.5 text-xs"
                      icon={<MessageSquare className="h-3.5 w-3.5" />}
                    />
                    <Link
                      href={q.discussionUrl}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="btn-ghost px-3 py-1.5 text-xs"
                    >
                      Original thread <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                    <StatusSelect
                      endpoint={`/api/questions/${q.id}`}
                      value={q.status}
                      options={[
                        { value: "new", label: "New" },
                        { value: "reviewed", label: "Reviewed" },
                        { value: "answered", label: "Answered" },
                        { value: "archived", label: "Archived" },
                      ]}
                      className="ml-auto"
                    />
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
