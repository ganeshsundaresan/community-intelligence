import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { auditLogs, sources as sourcesTable } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { getConnector } from "@/lib/connectors";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/http";
import { requireSource } from "@/lib/tenant";

const patchSchema = z.object({
  enabled: z.boolean().optional(),
  name: z.string().trim().min(1).max(200).optional(),
  keywords: z.array(z.string().trim().max(80)).max(30).optional(),
  frequencyMinutes: z.number().int().min(15).max(10080).optional(),
});

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const { source, organisationId } = await requireSource(id, user.id);
    const input = patchSchema.parse(await readJson<unknown>(request));
    const connector = getConnector(source.type);
    const availability = connector.availability();

    const nextEnabled = input.enabled ?? source.enabled;
    await getDb()
      .update(sourcesTable)
      .set({
        ...(input.name ? { name: input.name } : {}),
        ...(input.keywords ? { keywords: input.keywords } : {}),
        ...(input.frequencyMinutes ? { frequencyMinutes: input.frequencyMinutes } : {}),
        enabled: nextEnabled,
        ...(input.enabled === false
          ? { status: "paused" as const, statusDetail: "Monitoring paused by a user." }
          : input.enabled === true
            ? { status: availability.status, statusDetail: availability.detail }
            : {}),
      })
      .where(eq(sourcesTable.id, id));

    await getDb().insert(auditLogs).values({
      organisationId,
      actorType: "user",
      actorId: user.id,
      action: "source.update",
      entity: "source",
      entityId: id,
      meta: input,
    });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Invalid source update" }, { status: 400 });
    }
    return errorResponse(error);
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const { organisationId } = await requireSource(id, user.id);
    await getDb().delete(sourcesTable).where(eq(sourcesTable.id, id));
    await getDb().insert(auditLogs).values({
      organisationId,
      actorType: "user",
      actorId: user.id,
      action: "source.delete",
      entity: "source",
      entityId: id,
    });
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
