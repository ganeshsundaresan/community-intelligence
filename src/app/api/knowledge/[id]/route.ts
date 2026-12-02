import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { knowledgeDocuments } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse } from "@/lib/http";
import { requireKnowledgeDocument } from "@/lib/tenant";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await requireKnowledgeDocument(id, user.id);
    await getDb().delete(knowledgeDocuments).where(eq(knowledgeDocuments.id, id));
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
