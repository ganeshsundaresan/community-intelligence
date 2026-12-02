import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { auditLogs, organisations, projects } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { requireProjectAccess } from "@/lib/tenant";

const schema = z.object({
  organisationId: z.string().uuid(),
  projectId: z.string().uuid(),
  organisation: z
    .object({
      name: z.string().trim().min(2).max(120),
      notificationEmail: z.union([z.string().trim().email().max(254), z.literal("")]),
      retentionDays: z.number().int().min(7).max(3650),
    })
    .optional(),
  project: z
    .object({
      name: z.string().trim().min(1).max(160),
      industry: z.string().trim().min(1).max(80),
      keywords: z.array(z.string().trim().max(80)).max(40),
      categories: z.array(z.string().trim().max(120)).max(60),
    })
    .optional(),
});

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const input = schema.parse(await readJson<unknown>(request));
    const access = await requireProjectAccess(input.projectId, user.id);
    if (access.organisationId !== input.organisationId) {
      throw new HttpError(403, "Workspace and project do not match");
    }
    if (input.organisation && !["owner", "admin"].includes(access.role)) {
      throw new HttpError(403, "Only owners and admins can change workspace settings");
    }

    const db = getDb();
    if (input.organisation) {
      await db
        .update(organisations)
        .set({
          name: input.organisation.name,
          notificationEmail: input.organisation.notificationEmail || null,
          retentionDays: input.organisation.retentionDays,
        })
        .where(eq(organisations.id, input.organisationId));
    }
    if (input.project) {
      await db
        .update(projects)
        .set({
          name: input.project.name,
          industry: input.project.industry,
          keywords: Array.from(new Set(input.project.keywords)),
          categories: Array.from(new Set(input.project.categories)),
        })
        .where(eq(projects.id, input.projectId));
    }
    await db.insert(auditLogs).values({
      organisationId: input.organisationId,
      actorType: "user",
      actorId: user.id,
      action: "settings.update",
      entity: "project",
      entityId: input.projectId,
      meta: { organisationChanged: !!input.organisation, projectChanged: !!input.project },
    });
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Invalid settings" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
