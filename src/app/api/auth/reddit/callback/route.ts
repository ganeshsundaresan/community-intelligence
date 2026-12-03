import { cookies } from "next/headers";
import { ORG_COOKIE, getCurrentUser, listOrganisations } from "@/lib/auth";
import { exchangeRedditCode } from "@/lib/reddit-auth";

const STATE_COOKIE = "reddit_oauth_state";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const stateCookie = jar.get(STATE_COOKIE)?.value;
  jar.delete(STATE_COOKIE);

  const error = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (error || !code || !state || !stateCookie || state !== stateCookie) {
    const target = new URL("/app/settings", url.origin);
    target.searchParams.set("reddit", "error");
    target.searchParams.set("reason", error ?? "Invalid OAuth state");
    return Response.redirect(target, 302);
  }

  const user = await getCurrentUser();
  if (!user) return Response.redirect(new URL("/login", url.origin), 302);

  const orgs = await listOrganisations(user.id);
  const org = orgs.find((o) => o.id === jar.get(ORG_COOKIE)?.value) ?? orgs[0];
  if (!org || !["owner", "admin"].includes(org.role)) {
    const target = new URL("/app/settings", url.origin);
    target.searchParams.set("reddit", "error");
    target.searchParams.set("reason", "Only owners and admins can connect Reddit");
    return Response.redirect(target, 302);
  }

  try {
    const { username } = await exchangeRedditCode(code);
    const target = new URL("/app/settings", url.origin);
    target.searchParams.set("reddit", "connected");
    if (username) target.searchParams.set("user", username);
    return Response.redirect(target, 302);
  } catch (err) {
    const target = new URL("/app/settings", url.origin);
    target.searchParams.set("reddit", "error");
    target.searchParams.set(
      "reason",
      err instanceof Error ? err.message.slice(0, 200) : "Reddit authorization failed",
    );
    return Response.redirect(target, 302);
  }
}
