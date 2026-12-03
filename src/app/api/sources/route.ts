import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { auditLogs, sources } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { getConnector } from "@/lib/connectors";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs";
import { requireProjectAccess } from "@/lib/tenant";
import { assertSafePublicUrl } from "@/lib/urls";

const schema = z.object({
  projectId: z.string().uuid(),
  type: z.enum(["rss", "reddit", "reddit_rss", "reddit_archive", "forum", "facebook", "import"]),
  name: z.string().trim().min(1).max(200),
  url: z.string().trim().max(2000).optional().default(""),
  config: z.record(z.string(), z.unknown()).optional().default({}),
  keywords: z.array(z.string().trim().max(80)).max(30).optional().default([]),
  frequencyMinutes: z.number().int().min(15).max(10080).optional().default(60),
});

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const projectId = new URL(request.url).searchParams.get("projectId");
    if (!projectId) throw new HttpError(400, "projectId is required");
    await requireProjectAccess(projectId, user.id);
    const rows = await getDb().select().from(sources).where(eq(sources.projectId, projectId));
    return Response.json({ sources: rows });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const input = schema.parse(await readJson<unknown>(request));
    const access = await requireProjectAccess(input.projectId, user.id);

    const connector = getConnector(input.type);
    const availability = connector.availability();

    let url = input.url || null;
    const config = { ...input.config };
    if (input.type === "reddit" || input.type === "reddit_archive") {
      const subreddit = String(config.subreddit ?? "").replace(/^r\//i, "").trim();
      const query = String(config.query ?? "").trim();
      if (subreddit && !/^[A-Za-z0-9_]{2,60}$/.test(subreddit)) {
        throw new HttpError(400, "Enter a valid subreddit name");
      }
      if (!subreddit && query.length < 2) {
        throw new HttpError(400, "Enter a topic to search, or a subreddit name");
      }
      if (query && query.length > 200) throw new HttpError(400, "Topic is too long");
      config.subreddit = subreddit || undefined;
      config.query = query || undefined;
      url = subreddit
        ? `https://www.reddit.com/r/${subreddit}/`
        : `https://www.reddit.com/search/?q=${encodeURIComponent(query)}`;
    }
    if (input.type === "rss") {
      if (!url) throw new HttpError(400, "A feed URL is required");
      const safe = await assertSafePublicUrl(url);
      url = safe.toString();
    }

    const inserted = await getDb()
      .insert(sources)
      .values({
        projectId: input.projectId,
        type: input.type,
        name: input.name || (url ?? "Source"),
        url,
        config,
        keywords: input.keywords,
        frequencyMinutes: input.frequencyMinutes,
        enabled: availability.available,
        status: availability.status,
        statusDetail: availability.detail,
        compliance: connector.compliance,
      })
      .returning();

    await getDb().insert(auditLogs).values({
      organisationId: access.organisationId,
      actorType: "user",
      actorId: user.id,
      action: "source.create",
      entity: "source",
      entityId: inserted[0].id,
      meta: { type: input.type },
    });

    if (availability.available && input.type !== "import") {
      await enqueueJob("sync_source", { sourceId: inserted[0].id }, { dedupeKey: `sync:${inserted[0].id}` });
    }

    return Response.json({ source: inserted[0] }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Invalid source" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
