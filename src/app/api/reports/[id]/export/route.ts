import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { organisations, projects } from "@/db/schema";
import { requireApiUser } from "@/lib/auth";
import { errorResponse, HttpError } from "@/lib/http";
import { reportToCsv, reportToPdf, type ReportContent } from "@/lib/reports";
import { requireReport } from "@/lib/tenant";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireApiUser();
    const { id } = await ctx.params;
    const { report } = await requireReport(id, user.id);
    const format = new URL(request.url).searchParams.get("format") ?? "csv";
    const content = report.content as unknown as ReportContent;
    const filename = `${report.type}-community-intelligence-${report.createdAt.toISOString().slice(0, 10)}`;

    if (format === "pdf") {
      const meta = await getDb()
        .select({ company: organisations.name, project: projects.name })
        .from(projects)
        .innerJoin(organisations, eq(organisations.id, projects.organisationId))
        .where(eq(projects.id, report.projectId))
        .limit(1);
      const bytes = await reportToPdf({
        title: `Community Intel - ${report.type} report`,
        summary: report.summary,
        content,
        company: meta[0]?.company,
        project: meta[0]?.project,
      });
      return new Response(Buffer.from(bytes), {
        headers: {
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="${filename}.pdf"`,
          "cache-control": "private, no-store",
        },
      });
    }
    if (format !== "csv") throw new HttpError(400, "Supported formats: csv, pdf");
    return new Response(reportToCsv(content), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${filename}.csv"`,
        "cache-control": "private, no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
