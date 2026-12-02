import { requireApiUser } from "@/lib/auth";
import { errorResponse, HttpError } from "@/lib/http";
import { questionList } from "@/lib/queries";
import { requireProjectAccess } from "@/lib/tenant";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const url = new URL(request.url);
    const projectId = url.searchParams.get("projectId");
    if (!projectId) throw new HttpError(400, "projectId is required");
    await requireProjectAccess(projectId, user.id);
    const items = await questionList(projectId, {
      status: url.searchParams.get("status") ?? undefined,
      priority: url.searchParams.get("priority") ?? undefined,
      search: url.searchParams.get("q") ?? undefined,
      limit: Math.min(200, Number(url.searchParams.get("limit") ?? 100)),
    });
    return Response.json({ questions: items });
  } catch (error) {
    return errorResponse(error);
  }
}
