import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { knowledgeDocuments } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs";
import { requireKnowledgeDocument } from "@/lib/tenant";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await requireKnowledgeDocument(id, user.id);
    await getDb()
      .update(knowledgeDocuments)
      .set({ status: "pending", error: null, updatedAt: new Date() })
      .where(eq(knowledgeDocuments.id, id));
    await enqueueJob("ingest_document", { documentId: id }, { dedupeKey: `doc:${id}` });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
