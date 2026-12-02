import { getDb } from "@/db";
import { knowledgeDocuments } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { extractDocx, extractPdf } from "@/lib/extract";
import { assertSameOrigin, errorResponse, HttpError } from "@/lib/http";
import { enqueueJob } from "@/lib/jobs";
import { requireProjectAccess } from "@/lib/tenant";

const MAX_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const form = await request.formData();
    const projectId = String(form.get("projectId") ?? "");
    if (!projectId) throw new HttpError(400, "projectId is required");
    const access = await requireProjectAccess(projectId, user.id);

    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "No file uploaded");
    if (file.size > MAX_BYTES) throw new HttpError(413, "Files must be 10 MB or smaller");

    const name = file.name || "document";
    const ext = name.toLowerCase().split(".").pop() ?? "";
    const buffer = await file.arrayBuffer();
    let text = "";
    if (ext === "pdf") {
      text = await extractPdf(buffer);
    } else if (ext === "docx") {
      text = await extractDocx(buffer);
    } else if (["txt", "md", "markdown", "csv"].includes(ext) || file.type.startsWith("text/")) {
      text = new TextDecoder().decode(buffer);
    } else {
      throw new HttpError(415, "Supported file types: PDF, DOCX, TXT, Markdown");
    }
    text = text.replace(/\u0000/g, "").trim();
    if (text.length < 40) throw new HttpError(422, "No readable text could be extracted from that file");

    const inserted = await getDb()
      .insert(knowledgeDocuments)
      .values({
        projectId,
        title: name.replace(/\.[^.]+$/, "").slice(0, 300),
        sourceType: "file",
        mimeType: file.type || ext,
        content: text.slice(0, 500_000),
        status: "pending",
      })
      .returning({ id: knowledgeDocuments.id });

    await enqueueJob("ingest_document", { documentId: inserted[0].id }, { dedupeKey: `doc:${inserted[0].id}` });
    return Response.json({ id: inserted[0].id, organisationId: access.organisationId }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
