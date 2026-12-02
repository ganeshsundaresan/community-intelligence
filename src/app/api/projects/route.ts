import { inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { projects } from "@/db/schema";
import { listOrganisations, requireApiUser } from "@/lib/auth";
import { errorResponse } from "@/lib/http";

export async function GET() {
  try {
    const user = await requireApiUser();
    const organisations = await listOrganisations(user.id);
    const projectRows = organisations.length
      ? await getDb()
          .select({
            id: projects.id,
            organisationId: projects.organisationId,
            name: projects.name,
            industry: projects.industry,
            isDemo: projects.isDemo,
          })
          .from(projects)
          .where(inArray(projects.organisationId, organisations.map((o) => o.id)))
      : [];
    return Response.json({ organisations, projects: projectRows });
  } catch (error) {
    return errorResponse(error);
  }
}
