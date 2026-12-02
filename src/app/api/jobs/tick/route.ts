import { errorResponse, HttpError } from "@/lib/http";
import { tick } from "@/lib/jobs";

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return process.env.NODE_ENV !== "production";
  const header = request.headers.get("authorization");
  const direct = request.headers.get("x-cron-secret");
  return header === `Bearer ${secret}` || direct === secret;
}

async function handle(request: Request) {
  try {
    if (!authorised(request)) throw new HttpError(401, "Unauthorised cron request");
    const url = new URL(request.url);
    const result = await tick({
      maxJobs: Math.min(25, Number(url.searchParams.get("maxJobs") ?? 10)),
      schedule: url.searchParams.get("schedule") !== "false",
    });
    return Response.json({ ok: true, ...result });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
