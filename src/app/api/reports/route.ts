import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { auditLogs, reports } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/http";
import { generateReport } from "@/lib/reports";
import { requireProjectAccess } from "@/lib/tenant";

const schema = z.object({
  projectId: z.string().uuid(),
  type: z.enum(["daily", "weekly", "monthly"]),
  force: z.boolean().optional().default(false),
});

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const projectId = new URL(request.url).searchParams.get("projectId");
    if (!projectId) return Response.json({ error: "projectId is required" }, { status: 400 });
    await requireProjectAccess(projectId, user.id);
    const rows = await getDb()
      .select()
      .from(reports)
      .where(eq(reports.projectId, projectId))
      .orderBy(desc(reports.createdAt));
    return Response.json({ reports: rows });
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
    const id = await generateReport(input.projectId, input.type, input.force);
    await getDb().insert(auditLogs).values({
      organisationId: access.organisationId,
      actorType: "user",
      actorId: user.id,
      action: "report.generate",
      entity: "report",
      entityId: id,
      meta: { type: input.type },
    });
    return Response.json({ id }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Invalid report request" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
