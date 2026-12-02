import { z } from "zod";
import { getDb } from "@/db";
import { auditLogs, sources } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { getConnector } from "@/lib/connectors";
import { parseImportText } from "@/lib/connectors/import";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { processSource } from "@/lib/pipeline";
import { requireProjectAccess } from "@/lib/tenant";

const schema = z.object({
  projectId: z.string().uuid(),
  name: z.string().trim().min(1).max(200).default("Imported discussions"),
  format: z.enum(["csv", "json"]).default("csv"),
  text: z.string().min(1).max(2_000_000),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const input = schema.parse(await readJson<unknown>(request));
    const access = await requireProjectAccess(input.projectId, user.id);

    let items;
    try {
      items = parseImportText(input.text, input.format);
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : "Could not parse the file");
    }
    if (items.length === 0) throw new HttpError(400, "No valid rows found. Include at least a title or body column.");

    const connector = getConnector("import");
    const availability = connector.availability();
    const inserted = await getDb()
      .insert(sources)
      .values({
        projectId: input.projectId,
        type: "import",
        name: input.name,
        config: { items },
        status: availability.status,
        statusDetail: `${items.length} rows imported.`,
        compliance: connector.compliance,
        enabled: true,
      })
      .returning({ id: sources.id });

    const result = await processSource(inserted[0].id);
    await getDb().insert(auditLogs).values({
      organisationId: access.organisationId,
      actorType: "user",
      actorId: user.id,
      action: "import.create",
      entity: "source",
      entityId: inserted[0].id,
      meta: { rows: items.length, inserted: result.ok ? result.inserted : 0 },
    });
    return Response.json({
      ok: true,
      sourceId: inserted[0].id,
      imported: result.ok ? result.inserted : 0,
      rows: items.length,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: error.issues[0]?.message ?? "Invalid import" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
