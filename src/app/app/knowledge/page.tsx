import { BookOpen, FileText, Globe, Loader2, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { getDb } from "@/db";
import { knowledgeChunks, knowledgeDocuments } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import { ActionButton } from "@/components/actions";
import { KnowledgeForm } from "@/components/forms-kb";
import { Badge, Card, PageHeader } from "@/components/ui";
import { SectionTabs, SOURCE_TABS } from "@/components/section-tabs";
import { getWorkspace } from "@/lib/auth";
import { relativeTime, truncate } from "@/lib/format";

export const metadata: Metadata = { title: "Knowledge base" };
export const dynamic = "force-dynamic";

export default async function KnowledgePage() {
  const workspace = await getWorkspace();
  const project = workspace.project!;
  const docs = await getDb()
    .select({
      id: knowledgeDocuments.id,
      title: knowledgeDocuments.title,
      sourceType: knowledgeDocuments.sourceType,
      url: knowledgeDocuments.url,
      status: knowledgeDocuments.status,
      error: knowledgeDocuments.error,
      createdAt: knowledgeDocuments.createdAt,
      chunks: sql<number>`count(${knowledgeChunks.id})::int`,
    })
    .from(knowledgeDocuments)
    .leftJoin(knowledgeChunks, eq(knowledgeChunks.documentId, knowledgeDocuments.id))
    .where(eq(knowledgeDocuments.projectId, project.id))
    .groupBy(knowledgeDocuments.id)
    .orderBy(knowledgeDocuments.createdAt);

  const ready = docs.filter((d) => d.status === "ready").length;
  const chunks = docs.reduce((sum, d) => sum + Number(d.chunks), 0);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Your own ground truth"
        title="Knowledge base"
        description="Connect the content your business already trusts. Answers are generated only from these sources, with citations — and withheld when nothing reliable matches."
        actions={
          <>
            <Badge tone="good">{ready} indexed</Badge>
            <Badge tone="cyan">{chunks} chunks</Badge>
          </>
        }
      />

      <SectionTabs tabs={SOURCE_TABS} />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          {docs.length === 0 ? (
            <Card className="flex flex-col items-center px-6 py-14 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03]">
                <BookOpen className="h-5 w-5 text-signal-400" />
              </div>
              <p className="text-base font-medium text-mist-100">Teach the AI what you know</p>
              <p className="mt-1.5 max-w-md text-sm text-mist-500">
                Add your pricing guide, warranty terms, FAQs or technical documentation. The response studio will quote and link these instead of inventing answers.
              </p>
            </Card>
          ) : (
            docs.map((doc) => (
              <Card key={doc.id} className="p-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-mist-400">
                    {doc.sourceType === "url" ? <Globe className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-medium text-mist-100">{doc.title}</h3>
                      <Badge
                        tone={doc.status === "ready" ? "good" : doc.status === "error" ? "bad" : "warn"}
                      >
                        {doc.status === "processing" ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : null}
                        {doc.status}
                      </Badge>
                      <span className="text-[11px] text-mist-600">{Number(doc.chunks)} chunks</span>
                    </div>
                    {doc.url ? (
                      <a
                        href={doc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-0.5 block truncate text-[11px] text-signal-300/80 hover:text-signal-200"
                      >
                        {doc.url}
                      </a>
                    ) : null}
                    <p className="mt-1 text-[11px] text-mist-600">
                      {doc.sourceType} · added {relativeTime(doc.createdAt)}
                    </p>
                    {doc.error ? <p className="mt-1.5 text-[11px] leading-relaxed text-bad">{truncate(doc.error, 240)}</p> : null}
                    <div className="mt-3 flex items-center gap-2 border-t border-white/[0.055] pt-2.5">
                      <ActionButton
                        endpoint={`/api/knowledge/${doc.id}/reindex`}
                        label="Re-index"
                        pendingLabel="Indexing…"
                        className="btn-ghost px-3 py-1 text-xs"
                      />
                      <ActionButton
                        endpoint={`/api/knowledge/${doc.id}`}
                        method="DELETE"
                        label="Delete"
                        pendingLabel="Deleting…"
                        className="btn-ghost px-3 py-1 text-xs hover:text-bad"
                        confirmText={`Delete “${doc.title}” and all its indexed chunks?`}
                      />
                    </div>
                  </div>
                </div>
              </Card>
            ))
          )}
        </div>

        <div className="space-y-4">
          <Card className="p-5">
            <p className="label mb-3">Add knowledge</p>
            <KnowledgeForm projectId={project.id} />
          </Card>
          <Card className="p-5">
            <p className="label mb-2 flex items-center gap-1.5"><Sparkles className="h-3 w-3 text-signal-400" /> How retrieval works</p>
            <ul className="space-y-2 text-xs leading-relaxed text-mist-500">
              <li>• Content is chunked, embedded and stored in Postgres with pgvector.</li>
              <li>• A question is embedded and matched against your project only.</li>
              <li>• Weak matches return &ldquo;no reliable answer&rdquo; rather than a guess.</li>
              <li>• Every draft includes the source article and URL for review.</li>
              <li>• With no AI key, answers use an extractive fallback — clearly labelled.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
