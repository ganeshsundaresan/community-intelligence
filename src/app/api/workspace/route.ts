import { cookies } from "next/headers";
import { z } from "zod";
import { ORG_COOKIE, PROJECT_COOKIE, listOrganisations, requireApiUser } from "@/lib/auth";
import { assertSameOrigin, errorResponse, HttpError, readJson } from "@/lib/http";
import { requireProjectAccess } from "@/lib/tenant";

const schema = z.object({
  organisationId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await requireApiUser();
    const input = schema.parse(await readJson<unknown>(request));
    const jar = await cookies();

    if (input.organisationId) {
      const orgs = await listOrganisations(user.id);
      const org = orgs.find((o) => o.id === input.organisationId);
      if (!org) throw new HttpError(403, "You do not have access to that workspace");
      jar.set(ORG_COOKIE, org.id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 31536000 });
    }

    if (input.projectId) {
      const access = await requireProjectAccess(input.projectId, user.id);
      jar.set(PROJECT_COOKIE, input.projectId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 31536000 });
      jar.set(ORG_COOKIE, access.organisationId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 31536000 });
    } else if (input.organisationId) {
      jar.delete(PROJECT_COOKIE);
    }

    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json({ error: "Invalid workspace selection" }, { status: 400 });
    }
    return errorResponse(error);
  }
}
