import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { createSession } from "@/lib/auth";
import { verifyPassword } from "@/lib/crypto";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { clientKey, rateLimit } from "@/lib/rate-limit";

const schema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(200),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    if (!rateLimit(clientKey(request, "login"), 10, 15 * 60_000)) {
      throw new HttpError(429, "Too many sign-in attempts. Try again in 15 minutes.");
    }
    const input = schema.parse(await readJson<unknown>(request));
    const db = getDb();
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, input.email.toLowerCase()))
      .limit(1);
    const user = rows[0];
    const valid = user ? await verifyPassword(input.password, user.passwordHash) : false;
    if (!user || !valid) throw new HttpError(401, "Email or password is incorrect");
    await createSession(user.id);
    return Response.json({ ok: true, user: { id: user.id, name: user.name, email: user.email } });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Enter a valid email and password" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
