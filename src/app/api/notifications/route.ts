import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { cookies } from "next/headers";
import { getDb } from "@/db";
import { notifications } from "@/db/schema";
import { ORG_COOKIE, listOrganisations, requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";

async function activeOrg(userId: string) {
  const orgs = await listOrganisations(userId);
  if (orgs.length === 0) throw new HttpError(403, "No workspace");
  const jar = await cookies();
  const cookieOrg = jar.get(ORG_COOKIE)?.value;
  return orgs.find((o) => o.id === cookieOrg) ?? orgs[0];
}

const patchSchema = z.object({ id: z.string().uuid().optional(), all: z.boolean().optional() });

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const orgId = new URL(request.url).searchParams.get("organisationId");
    const org = orgId
      ? (await listOrganisations(user.id)).find((o) => o.id === orgId)
      : await activeOrg(user.id);
    if (!org) throw new HttpError(403, "No access to that workspace");
    const rows = await getDb()
      .select()
      .from(notifications)
      .where(eq(notifications.organisationId, org.id))
      .orderBy(desc(notifications.createdAt))
      .limit(100);
    return Response.json({ notifications: rows });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const input = patchSchema.parse(await readJson<unknown>(request));
    const org = await activeOrg(user.id);
    const db = getDb();
    if (input.all) {
      await db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(and(eq(notifications.organisationId, org.id), sql`${notifications.readAt} is null`));
      return Response.json({ ok: true });
    }
    if (!input.id) throw new HttpError(400, "Provide a notification id or all=true");
    const updated = await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.id, input.id), eq(notifications.organisationId, org.id)))
      .returning({ id: notifications.id });
    if (updated.length === 0) throw new HttpError(404, "Notification not found");
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "Invalid request" }, { status: 400 });
    return errorResponse(error);
  }
}
