import { requireApiUser } from "@/lib/auth";
import { discoverSources } from "@/lib/connectors";
import { errorResponse } from "@/lib/http";

export async function GET(request: Request) {
  try {
    await requireApiUser();
    const industry = new URL(request.url).searchParams.get("industry") ?? "solar";
    return Response.json({ suggestions: discoverSources(industry) });
  } catch (error) {
    return errorResponse(error);
  }
}
