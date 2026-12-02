import { ArrowUpRight, Check, CopyCheck, MessageSquare, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { CopyButton, ActionButton } from "@/components/actions";
import { StudioGenerator, type StudioTarget } from "@/components/studio";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { getDb } from "@/db";
import { discussions, opportunities, questions, suggestedResponses } from "@/db/schema";
import { getWorkspace } from "@/lib/auth";
import { relativeTime, truncate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function StudioPage() {
  const workspace = await getWorkspace();
  const project = workspace.project!;
  const db = getDb();

  const [questionRows, opportunityRows, drafts] = await Promise.all([
    db
      .select({ id: questions.id, text: questions.text, priority: questions.priority, hasAnswer: questions.noReliableAnswer })
      .from(questions)
      .where(eq(questions.projectId, project.id))
      .orderBy(
        sql`case ${questions.priority} when 'high' then 0 when 'medium' then 1 else 2 end`,
        desc(questions.detectedAt),
      )
      .limit(25),
    db
      .select({
        id: opportunities.discussionId,
        title: discussions.title,
        score: opportunities.score,
      })
      .from(opportunities)
      .innerJoin(discussions, eq(discussions.id, opportunities.discussionId))
      .where(eq(opportunities.projectId, project.id))
      .orderBy(desc(opportunities.score))
      .limit(15),
    db
      .select({
        id: suggestedResponses.id,
        content: suggestedResponses.content,
        style: suggestedResponses.style,
        status: suggestedResponses.status,
        sources: suggestedResponses.sources,
        engine: suggestedResponses.engine,
        createdAt: suggestedResponses.createdAt,
        discussionId: suggestedResponses.discussionId,
        questionId: suggestedResponses.questionId,
        discussionTitle: discussions.title,
        discussionUrl: discussions.url,
        questionText: questions.text,
      })
      .from(suggestedResponses)
      .leftJoin(discussions, eq(discussions.id, suggestedResponses.discussionId))
      .leftJoin(questions, eq(questions.id, suggestedResponses.questionId))
      .where(eq(suggestedResponses.projectId, project.id))
      .orderBy(desc(suggestedResponses.createdAt))
      .limit(30),
  ]);

  const targets: StudioTarget[] = [
    ...questionRows
      .slice()
      .sort((a, b) => Number(a.hasAnswer) - Number(b.hasAnswer))
      .map((q) => ({
        id: q.id,
        kind: "question" as const,
        label: truncate(q.text, 90),
        answerable: !q.hasAnswer,
      })),
    ...opportunityRows.map((o) => ({ id: o.id, kind: "discussion" as const, label: truncate(o.title, 90) })),
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Human in the loop"
        title="AI response studio"
        description="Generates a draft grounded in your knowledge base, with citations. You review, edit and post it yourself on the original platform."
        actions={<Badge tone="violet"><ShieldCheck className="h-3 w-3" /> Approval required</Badge>}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {drafts.length === 0 ? (
            <EmptyState
              title="No response drafts yet"
              description="Pick a question or opportunity on the right and generate a sourced draft. The AI will only answer from your knowledge base."
            />
          ) : (
            drafts.map((d) => (
              <Card key={d.id} className="p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={d.status === "approved" ? "good" : d.status === "rejected" ? "bad" : "warn"}>
                    {d.status}
                  </Badge>
                  <Badge>{d.style}</Badge>
                  <Badge>{d.engine === "openai" ? "AI" : "Offline fallback"}</Badge>
                  <span className="ml-auto text-[11px] text-mist-600">{relativeTime(d.createdAt)}</span>
                </div>

                <p className="mt-2 text-xs text-mist-500">
                  {d.questionText ? `Question: ${truncate(d.questionText, 140)}` : d.discussionTitle ? `Thread: ${truncate(d.discussionTitle, 140)}` : "Draft reply"}
                </p>

                <div className="mt-3 whitespace-pre-line rounded-xl border border-white/[0.07] bg-ink-950/50 p-4 text-[13px] leading-relaxed text-mist-300">
                  {d.content}
                </div>

                {d.sources.length > 0 ? (
                  <div className="mt-3">
                    <p className="label mb-1.5">Grounded in</p>
                    <div className="flex flex-wrap gap-1.5">
                      {d.sources.map((s, i) => (
                        <a
                          key={`${s.title}-${i}`}
                          href={s.url ?? "#"}
                          target={s.url ? "_blank" : undefined}
                          rel="noopener noreferrer"
                          className="badge border-signal-500/20 bg-signal-500/[0.07] text-signal-300 hover:text-signal-200"
                        >
                          {truncate(s.title, 48)}
                        </a>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-[11px] text-warn/80">No knowledge source was attached — review carefully before use.</p>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.055] pt-3">
                  <CopyButton text={d.content} />
                  <ActionButton
                    endpoint={`/api/responses/${d.id}`}
                    method="PATCH"
                    body={{ status: "approved" }}
                    label="Approve"
                    pendingLabel="Saving…"
                    className="btn-secondary px-3 py-1.5 text-xs"
                    icon={<Check className="h-3.5 w-3.5" />}
                  />
                  <ActionButton
                    endpoint={`/api/responses/${d.id}`}
                    method="PATCH"
                    body={{ status: "rejected" }}
                    label="Reject"
                    pendingLabel="Saving…"
                    className="btn-ghost px-3 py-1.5 text-xs"
                    icon={<X className="h-3.5 w-3.5" />}
                  />
                  {d.discussionUrl ? (
                    <Link
                      href={d.discussionUrl}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="btn-ghost ml-auto px-3 py-1.5 text-xs"
                    >
                      Open thread to post manually <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : null}
                </div>
              </Card>
            ))
          )}
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <p className="label mb-3">Generate a draft</p>
            <StudioGenerator targets={targets} />
          </Card>

          <Card className="p-5">
            <p className="label mb-2 flex items-center gap-1.5"><MessageSquare className="h-3 w-3 text-signal-400" /> Review checklist</p>
            <ul className="space-y-2 text-xs leading-relaxed text-mist-500">
              <li className="flex gap-1.5"><CopyCheck className="mt-0.5 h-3 w-3 shrink-0 text-good" /> Confirm the facts match your current prices and policies.</li>
              <li className="flex gap-1.5"><CopyCheck className="mt-0.5 h-3 w-3 shrink-0 text-good" /> Post from a named business account and disclose your affiliation.</li>
              <li className="flex gap-1.5"><CopyCheck className="mt-0.5 h-3 w-3 shrink-0 text-good" /> Read the community rules before replying; some ban promotion.</li>
              <li className="flex gap-1.5"><CopyCheck className="mt-0.5 h-3 w-3 shrink-0 text-good" /> Add value first. Skip threads where you cannot help.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
