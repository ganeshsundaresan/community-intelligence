import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { auditLogs, suggestedResponses } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/http";
import { requireResponse } from "@/lib/tenant";

const schema = z.object({ status: z.enum(["draft", "approved", "rejected"]) });

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const { organisationId } = await requireResponse(id, user.id);
    const input = schema.parse(await readJson<unknown>(request));
    await getDb()
      .update(suggestedResponses)
      .set({ status: input.status, reviewedAt: input.status === "draft" ? null : new Date() })
      .where(eq(suggestedResponses.id, id));
    await getDb().insert(auditLogs).values({
      organisationId,
      actorType: "user",
      actorId: user.id,
      action: `response.${input.status}`,
      entity: "suggested_response",
      entityId: id,
    });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "Invalid status" }, { status: 400 });
    return errorResponse(error);
  }
}
