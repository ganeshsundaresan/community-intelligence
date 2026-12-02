import { requireApiUser } from "@/lib/auth";
import { errorResponse, HttpError } from "@/lib/http";
import { feedData } from "@/lib/queries";
import { requireProjectAccess } from "@/lib/tenant";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const url = new URL(request.url);
    const projectId = url.searchParams.get("projectId");
    if (!projectId) throw new HttpError(400, "projectId is required");
    await requireProjectAccess(projectId, user.id);
    const items = await feedData(projectId, {
      sentiment: url.searchParams.get("sentiment") ?? undefined,
      minScore: url.searchParams.get("minScore") ? Number(url.searchParams.get("minScore")) : undefined,
      sourceId: url.searchParams.get("sourceId") ?? undefined,
      search: url.searchParams.get("q") ?? undefined,
      limit: Math.min(200, Number(url.searchParams.get("limit") ?? 60)),
    });
    return Response.json({ items });
  } catch (error) {
    return errorResponse(error);
  }
}
