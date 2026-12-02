import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLogs, competitors } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse } from "@/lib/http";
import { requireCompetitor } from "@/lib/tenant";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const { competitor, organisationId } = await requireCompetitor(id, user.id);
    await getDb().delete(competitors).where(eq(competitors.id, id));
    await getDb().insert(auditLogs).values({
      organisationId,
      actorType: "user",
      actorId: user.id,
      action: "competitor.delete",
      entity: "competitor",
      entityId: id,
      meta: { name: competitor.name },
    });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
