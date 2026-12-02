import { z } from "zod";
import { requireApiUser } from "@/lib/auth";
import { seedDemoWorkspace } from "@/lib/demo";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { requireProjectAccess } from "@/lib/tenant";

const schema = z.object({ projectId: z.string().uuid() });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const input = schema.parse(await readJson<unknown>(request));
    await requireProjectAccess(input.projectId, user.id);
    const counts = await seedDemoWorkspace(input.projectId);
    return Response.json({ ok: true, ...counts });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ error: "Invalid request" }, { status: 400 });
    if (error instanceof HttpError) return errorResponse(error);
    return errorResponse(error);
  }
}
