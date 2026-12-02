import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { auditLogs, knowledgeDocuments } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { fetchPage, sitemapUrls } from "@/lib/extract";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs";
import { requireProjectAccess } from "@/lib/tenant";
import { assertSafePublicUrl, fetchWithTimeout } from "@/lib/urls";

const schema = z.object({
  projectId: z.string().uuid(),
  sourceType: z.enum(["manual", "url"]),
  title: z.string().trim().max(300).optional(),
  content: z.string().max(500_000).optional(),
  url: z.string().trim().max(2000).optional(),
  sitemap: z.boolean().optional().default(false),
});

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const projectId = new URL(request.url).searchParams.get("projectId");
    if (!projectId) return Response.json({ error: "projectId is required" }, { status: 400 });
    await requireProjectAccess(projectId, user.id);
    const docs = await getDb()
      .select({
        id: knowledgeDocuments.id,
        title: knowledgeDocuments.title,
        sourceType: knowledgeDocuments.sourceType,
        url: knowledgeDocuments.url,
        status: knowledgeDocuments.status,
        error: knowledgeDocuments.error,
        createdAt: knowledgeDocuments.createdAt,
      })
      .from(knowledgeDocuments)
      .where(eq(knowledgeDocuments.projectId, projectId));
    return Response.json({ documents: docs });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const input = schema.parse(await readJson<unknown>(request));
    const access = await requireProjectAccess(input.projectId, user.id);
    const db = getDb();

    const documents: { title: string; url?: string; content: string }[] = [];

    if (input.sourceType === "manual") {
      if (!input.title || !input.content || input.content.trim().length < 20) {
        throw new HttpError(400, "Add a title and at least a short paragraph of content");
      }
      documents.push({ title: input.title, content: input.content });
    } else {
      if (!input.url) throw new HttpError(400, "A URL is required");
      const target = await assertSafePublicUrl(input.url);
      const isSitemap =
        input.sitemap || /sitemap.*\.xml$/i.test(target.pathname) || target.pathname.endsWith(".xml");
      if (isSitemap) {
        const res = await fetchWithTimeout(target.toString(), {
          headers: { accept: "application/xml,text/xml,*/*" },
        });
        if (!res.ok) throw new HttpError(422, `Sitemap returned HTTP ${res.status}`);
        const locs = sitemapUrls(await res.text(), 10);
        if (locs.length === 0) throw new HttpError(422, "No page URLs were found in that sitemap");
        const failures: string[] = [];
        for (const loc of locs) {
          try {
            const page = await fetchPage(loc);
            documents.push({ title: page.title, url: page.url, content: page.text });
          } catch (error) {
            failures.push(`${loc}: ${error instanceof Error ? error.message : "failed"}`);
          }
        }
        if (documents.length === 0) {
          throw new HttpError(422, `Could not index any pages. ${failures[0] ?? ""}`);
        }
      } else {
        const page = await fetchPage(target.toString());
        documents.push({ title: input.title || page.title, url: page.url, content: page.text });
      }
    }

    const insertedIds: string[] = [];
    for (const doc of documents) {
      const inserted = await db
        .insert(knowledgeDocuments)
        .values({
          projectId: input.projectId,
          title: doc.title.slice(0, 300),
          sourceType: input.sourceType,
          url: doc.url ?? null,
          content: doc.content,
          status: "pending",
        })
        .returning({ id: knowledgeDocuments.id });
      insertedIds.push(inserted[0].id);
      await enqueueJob("ingest_document", { documentId: inserted[0].id }, { dedupeKey: `doc:${inserted[0].id}` });
    }

    await db.insert(auditLogs).values({
      organisationId: access.organisationId,
      actorType: "user",
      actorId: user.id,
      action: "knowledge.create",
      entity: "knowledge_document",
      entityId: insertedIds[0],
      meta: { documents: insertedIds.length, sourceType: input.sourceType },
    });

    return Response.json({ documents: insertedIds.length, ids: insertedIds }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Invalid knowledge item" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
