import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { questions } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/http";
import { requireQuestion } from "@/lib/tenant";

const schema = z.object({
  status: z.enum(["new", "reviewed", "answered", "archived"]).optional(),
  priority: z.enum(["high", "medium", "low"]).optional(),
});

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await requireQuestion(id, user.id);
    const input = schema.parse(await readJson<unknown>(request));
    await getDb()
      .update(questions)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(questions.id, id));
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "Invalid status" }, { status: 400 });
    return errorResponse(error);
  }
}
