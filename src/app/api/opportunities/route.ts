import { requireApiUser } from "@/lib/auth";
import { errorResponse, HttpError } from "@/lib/http";
import { opportunityList } from "@/lib/queries";
import { requireProjectAccess } from "@/lib/tenant";

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const url = new URL(request.url);
    const projectId = url.searchParams.get("projectId");
    if (!projectId) throw new HttpError(400, "projectId is required");
    await requireProjectAccess(projectId, user.id);
    const items = await opportunityList(projectId, url.searchParams.get("level") ?? undefined);
    return Response.json({ opportunities: items });
  } catch (error) {
    return errorResponse(error);
  }
}
