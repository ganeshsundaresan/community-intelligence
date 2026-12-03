import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { sources } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse, readJson } from "@/lib/http";
import { processSource } from "@/lib/pipeline";
import { requireProjectAccess } from "@/lib/tenant";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

const schema = z.object({ projectId: z.string().uuid() });

/** Refresh every enabled source in the project right now. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const { projectId } = schema.parse(await readJson<unknown>(request));
    await requireProjectAccess(projectId, user.id);

    const rows = await getDb()
      .select({ id: sources.id, name: sources.name })
      .from(sources)
      .where(and(eq(sources.projectId, projectId), eq(sources.enabled, true)));

    let fetched = 0;
    let inserted = 0;
    const errors: string[] = [];
    for (const row of rows) {
      const result = await processSource(row.id);
      if (result.ok && "fetched" in result) {
        fetched += result.fetched ?? 0;
        inserted += result.inserted ?? 0;
      } else {
        errors.push(`${row.name}: ${"message" in result ? result.message : "failed"}`);
      }
    }

    return Response.json({ sources: rows.length, fetched, inserted, errors });
  } catch (error) {
    return errorResponse(error);
  }
}
