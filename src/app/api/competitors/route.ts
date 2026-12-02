import { z } from "zod";
import { getDb } from "@/db";
import { auditLogs, competitors } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/http";
import { requireProjectAccess } from "@/lib/tenant";
import { competitorList } from "@/lib/queries";
import { sanitizeHttpUrl } from "@/lib/urls";

const schema = z.object({
  projectId: z.string().uuid(),
  name: z.string().trim().min(1).max(160),
  aliases: z.array(z.string().trim().max(120)).max(12).optional().default([]),
  website: z.string().trim().max(500).optional().default(""),
});

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const projectId = new URL(request.url).searchParams.get("projectId");
    if (!projectId) return Response.json({ error: "projectId is required" }, { status: 400 });
    await requireProjectAccess(projectId, user.id);
    return Response.json(await competitorList(projectId));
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
    const inserted = await getDb()
      .insert(competitors)
      .values({
        projectId: input.projectId,
        name: input.name,
        aliases: input.aliases,
        website: sanitizeHttpUrl(input.website) ?? null,
      })
      .returning();
    await getDb().insert(auditLogs).values({
      organisationId: access.organisationId,
      actorType: "user",
      actorId: user.id,
      action: "competitor.create",
      entity: "competitor",
      entityId: inserted[0].id,
      meta: { name: input.name },
    });
    return Response.json({ competitor: inserted[0] }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "Invalid competitor" }, { status: 400 });
    return errorResponse(error);
  }
}
