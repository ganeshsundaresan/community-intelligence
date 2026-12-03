import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { aiConfig } from "@/lib/ai";
import { redditCredentials } from "@/lib/connectors/reddit";
import { emailConfigured } from "@/lib/email";
import { refreshRuntimeConfig } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  try {
    await getDb().execute(sql`select 1`);
    await refreshRuntimeConfig();
    const ai = aiConfig();
    const reddit = redditCredentials();
    return Response.json({
      status: "ok",
      database: "connected",
      latencyMs: Date.now() - started,
      ai: {
        configured: ai.configured,
        provider: ai.configured ? ai.provider : "heuristic",
        chatModel: ai.configured ? ai.chatModel : "local-heuristic-v1",
      },
      integrations: {
        redditConfigured: reddit.configured,
        redditAuthorized: reddit.authorized,
        redditApproved: reddit.approved,
        smtpConfigured: emailConfigured(),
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
