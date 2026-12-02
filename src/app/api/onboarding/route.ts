import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { organisationMembers, organisations, projects } from "@/db/schema";
import { ORG_COOKIE, PROJECT_COOKIE, listOrganisations, requireApiUser } from "@/lib/auth";
import { SOLAR_CATEGORIES } from "@/lib/analysis";
import { slugify } from "@/lib/crypto";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";

const schema = z.object({
  organisationName: z.string().trim().min(2).max(120),
  projectName: z.string().trim().min(2).max(120),
  industry: z.string().trim().min(2).max(80).default("solar"),
  keywords: z.string().max(2000).optional().default(""),
  categories: z.string().max(4000).optional().default(""),
});

function splitList(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 60);
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const input = schema.parse(await readJson<unknown>(request));
    const existing = await listOrganisations(user.id);
    if (existing.length > 0) {
      throw new HttpError(409, "You already belong to a workspace. Create additional workspaces from Settings.");
    }
    const db = getDb();
    let slug = slugify(input.organisationName);
    const taken = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.slug, slug));
    if (taken.length) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;

    const result = await db.transaction(async (tx) => {
      const orgRows = await tx
        .insert(organisations)
        .values({ name: input.organisationName, slug, notificationEmail: user.email })
        .returning({ id: organisations.id });
      await tx.insert(organisationMembers).values({
        organisationId: orgRows[0].id,
        userId: user.id,
        role: "owner",
      });
      const projectRows = await tx
        .insert(projects)
        .values({
          organisationId: orgRows[0].id,
          name: input.projectName,
          industry: input.industry,
          keywords:
            splitList(input.keywords).length > 0
              ? splitList(input.keywords)
              : input.industry === "solar"
                ? ["solar panels", "home battery", "inverter", "installer", "SEG"]
                : [],
          categories:
            splitList(input.categories).length > 0
              ? splitList(input.categories)
              : input.industry === "solar"
                ? SOLAR_CATEGORIES
                : [],
        })
        .returning({ id: projects.id });
      return { orgId: orgRows[0].id, projectId: projectRows[0].id };
    });

    const jar = await cookies();
    jar.set(ORG_COOKIE, result.orgId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 31536000 });
    jar.set(PROJECT_COOKIE, result.projectId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 31536000 });
    return Response.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
