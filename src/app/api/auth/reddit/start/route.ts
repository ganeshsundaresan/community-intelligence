import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { ORG_COOKIE, listOrganisations, requireApiUser } from "@/lib/auth";
import { redditAppCredentials, redditAuthorizeUrl } from "@/lib/reddit-auth";

const STATE_COOKIE = "reddit_oauth_state";

function secureCookies() {
  return (
    process.env.COOKIE_SECURE === "true" ||
    (process.env.COOKIE_SECURE !== "false" &&
      ((process.env.APP_URL ?? "").startsWith("https://") ||
        Boolean(process.env.RAILWAY_PUBLIC_DOMAIN)))
  );
}

export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    const orgs = await listOrganisations(user.id);
    const jar = await cookies();
    const org = orgs.find((o) => o.id === jar.get(ORG_COOKIE)?.value) ?? orgs[0];
    if (!org || !["owner", "admin"].includes(org.role)) {
      return Response.redirect(new URL("/app/settings?reddit=error", request.url), 302);
    }
    const { configured } = redditAppCredentials();
    if (!configured) {
      return Response.redirect(
        new URL("/app/settings?reddit=error&reason=Save+Reddit+credentials+first", request.url),
        302,
      );
    }

    const state = randomBytes(24).toString("base64url");
    jar.set(STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookies(),
      path: "/",
      maxAge: 600,
    });
    return Response.redirect(redditAuthorizeUrl(state), 302);
  } catch {
    return Response.redirect(new URL("/login", request.url), 302);
  }
}
