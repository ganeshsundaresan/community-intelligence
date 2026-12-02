import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { organisationMembers, organisations, projects, users } from "@/db/schema";
import { SOLAR_CATEGORIES } from "@/lib/analysis";
import { createSession } from "@/lib/auth";
import { hashPassword, slugify } from "@/lib/crypto";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { clientKey, rateLimit } from "@/lib/rate-limit";

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(200),
  organisationName: z.string().trim().min(2).max(120),
  projectName: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(80).optional().default("solar"),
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
    if (!rateLimit(clientKey(request, "signup"), 5, 60 * 60_000)) {
      throw new HttpError(429, "Too many sign-up attempts. Try again later.");
    }
    const body = await readJson<unknown>(request);
    const input = schema.parse(body);
    const email = input.email.toLowerCase();
    const db = getDb();

    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) throw new HttpError(409, "An account with that email already exists.");

    const passwordHash = await hashPassword(input.password);
    let slug = slugify(input.organisationName);
    const slugTaken = await db.select({ id: organisations.id }).from(organisations).where(eq(organisations.slug, slug)).limit(1);
    if (slugTaken.length > 0) slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;

    const result = await db.transaction(async (tx) => {
      const userRows = await tx
        .insert(users)
        .values({ name: input.name, email, passwordHash })
        .returning({ id: users.id, name: users.name, email: users.email });
      const user = userRows[0];
      const orgRows = await tx
        .insert(organisations)
        .values({ name: input.organisationName, slug, notificationEmail: email })
        .returning({ id: organisations.id });
      const org = orgRows[0];
      await tx.insert(organisationMembers).values({
        organisationId: org.id,
        userId: user.id,
        role: "owner",
      });
      await tx.insert(projects).values({
        organisationId: org.id,
        name:
          input.projectName ||
          (input.industry === "solar" ? "UK solar market" : `${input.industry} intelligence`),
        industry: input.industry,
        keywords:
          splitList(input.keywords).length > 0
            ? splitList(input.keywords)
            : input.industry === "solar"
              ? ["solar panels", "home battery", "inverter", "solar installer", "SEG", "export tariff"]
              : [],
        categories:
          splitList(input.categories).length > 0
            ? splitList(input.categories)
            : input.industry === "solar"
              ? SOLAR_CATEGORIES
              : [],
      });
      return { user, org };
    });

    await createSession(result.user.id);
    return Response.json({ ok: true, user: result.user });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
