import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { platformSettings } from "@/db/schema";
import { encryptSecret } from "./crypto";
import { getIntegrations, refreshRuntimeConfig } from "./runtime-config";
import { fetchWithTimeout } from "./urls";

const TOKEN_URL = "https://www.reddit.com/api/v1/access_token";
const ME_URL = "https://oauth.reddit.com/api/v1/me";

export function redditAppCredentials() {
  const overrides = getIntegrations().reddit;
  const clientId = overrides.clientId || process.env.REDDIT_CLIENT_ID || "";
  const clientSecret = overrides.clientSecret || process.env.REDDIT_CLIENT_SECRET || "";
  const userAgent =
    overrides.userAgent ||
    process.env.REDDIT_USER_AGENT ||
    "windows:community-intelligence:v1.0.0 (authorised read-only monitoring)";
  return { clientId, clientSecret, userAgent, configured: !!(clientId && clientSecret) };
}

export function redditRedirectUri(): string {
  const base =
    process.env.APP_URL ||
    (process.env.RAILWAY_PUBLIC_DOMAIN
      ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
      : "http://localhost:3000");
  return `${base.replace(/\/$/, "")}/api/auth/reddit/callback`;
}

export function redditAuthorizeUrl(state: string): string {
  const { clientId } = redditAppCredentials();
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    state,
    redirect_uri: redditRedirectUri(),
    duration: "permanent",
    scope: "read identity",
  });
  return `https://www.reddit.com/api/v1/authorize?${params.toString()}`;
}

type TokenPayload = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
};

async function tokenRequest(body: URLSearchParams): Promise<TokenPayload> {
  const { clientId, clientSecret, userAgent } = redditAppCredentials();
  const res = await fetchWithTimeout(
    TOKEN_URL,
    {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": userAgent,
      },
      body: body.toString(),
    },
    20_000,
  );
  const json = (await res.json().catch(() => ({}))) as TokenPayload;
  if (!res.ok || json.error || !json.access_token) {
    throw new Error(
      json.error
        ? `Reddit OAuth: ${json.error}`
        : `Reddit OAuth failed (${res.status})`,
    );
  }
  return json;
}

async function saveTokens(tokens: {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  username?: string | null;
}) {
  const db = getDb();
  const values: Partial<typeof platformSettings.$inferInsert> = {
    id: "default",
    redditAccessToken: encryptSecret(tokens.accessToken),
    redditTokenExpiresAt: new Date(Date.now() + (tokens.expiresIn ?? 3600) * 1000),
    updatedAt: new Date(),
  };
  if (tokens.refreshToken) values.redditRefreshToken = encryptSecret(tokens.refreshToken);
  if (tokens.username) values.redditUsername = tokens.username;
  await db
    .insert(platformSettings)
    .values(values as typeof platformSettings.$inferInsert)
    .onConflictDoUpdate({ target: platformSettings.id, set: values });
  await refreshRuntimeConfig();
}

export async function exchangeRedditCode(code: string) {
  const tokens = await tokenRequest(
    new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redditRedirectUri(),
    }),
  );

  let username: string | null = null;
  try {
    const me = await fetchWithTimeout(ME_URL, {
      headers: {
        authorization: `Bearer ${tokens.access_token}`,
        "user-agent": redditAppCredentials().userAgent,
      },
    });
    if (me.ok) {
      const data = (await me.json()) as { name?: string };
      username = data.name ?? null;
    }
  } catch {
    /* username is optional */
  }

  await saveTokens({
    accessToken: tokens.access_token!,
    refreshToken: tokens.refresh_token,
    expiresIn: tokens.expires_in,
    username,
  });
  return { username };
}

/**
 * Returns a usable Reddit bearer token:
 * - stored OAuth access token (web apps)
 * - refreshed via stored refresh token when expired
 * - fallback to client_credentials for legacy script apps
 */
export async function getRedditAccessToken(): Promise<string | null> {
  const reddit = getIntegrations().reddit;
  const { configured } = redditAppCredentials();
  if (!configured) return null;

  if (
    reddit.accessToken &&
    reddit.tokenExpiresAt &&
    reddit.tokenExpiresAt > Date.now() + 60_000
  ) {
    return reddit.accessToken;
  }

  if (reddit.refreshToken) {
    try {
      const tokens = await tokenRequest(
        new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: reddit.refreshToken,
        }),
      );
      await saveTokens({
        accessToken: tokens.access_token!,
        refreshToken: tokens.refresh_token,
        expiresIn: tokens.expires_in,
      });
      return tokens.access_token!;
    } catch (error) {
      console.warn("[reddit] token refresh failed:", error);
      return null;
    }
  }

  try {
    const tokens = await tokenRequest(
      new URLSearchParams({ grant_type: "client_credentials" }),
    );
    await saveTokens({
      accessToken: tokens.access_token!,
      expiresIn: tokens.expires_in,
    });
    return tokens.access_token!;
  } catch (error) {
    console.warn("[reddit] client_credentials unavailable:", error);
    return null;
  }
}

export async function disconnectReddit() {
  await getDb()
    .update(platformSettings)
    .set({
      redditAccessToken: null,
      redditRefreshToken: null,
      redditTokenExpiresAt: null,
      redditUsername: null,
      updatedAt: new Date(),
    })
    .where(eq(platformSettings.id, "default"));
  await refreshRuntimeConfig();
}
