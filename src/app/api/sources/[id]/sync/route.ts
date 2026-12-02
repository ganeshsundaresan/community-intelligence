import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse } from "@/lib/http";
import { processSource } from "@/lib/pipeline";
import { requireSource } from "@/lib/tenant";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { id } = await ctx.params;
    await requireSource(id, user.id);
    const result = await processSource(id);
    if (!result.ok) {
      return Response.json(
        { error: result.message ?? "Sync failed", status: "status" in result ? result.status : undefined },
        { status: 422 },
      );
    }
    return Response.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}
