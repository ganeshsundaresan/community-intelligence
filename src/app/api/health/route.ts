import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { aiConfig } from "@/lib/ai";
import { refreshRuntimeConfig } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  try {
    await getDb().execute(sql`select 1`);
    await refreshRuntimeConfig();
    const ai = aiConfig();
    return Response.json({
      status: "ok",
      database: "connected",
      latencyMs: Date.now() - started,
      ai: {
        configured: ai.configured,
        provider: ai.configured ? ai.provider : "heuristic",
        chatModel: ai.configured ? ai.chatModel : "local-heuristic-v1",
      },
      version: process.env.APP_VERSION ?? "0.1.0",
    });
  } catch (error) {
    return Response.json(
      {
        status: "error",
        database: "unavailable",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 503 },
    );
  }
}
