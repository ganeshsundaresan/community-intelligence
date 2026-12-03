import { getIntegrations } from "../runtime-config";
import { fetchWithTimeout } from "../urls";
import type { Connector, ConnectorOutcome, ConnectorSource, NewComment, NewItem } from "./types";

type RedditPost = {
  id: string;
  title: string;
  selftext?: string;
  author?: string;
  subreddit?: string;
  permalink?: string;
  url?: string;
  created_utc?: number;
  num_comments?: number;
  link_flair_text?: string;
};

type RedditListing = {
  data?: { children?: { kind: string; data: RedditPost & Record<string, unknown> }[] };
};

const TOKEN_URL = "https://www.reddit.com/api/v1/access_token";
const API = "https://oauth.reddit.com";

let tokenCache: { token: string; expiresAt: number; clientId: string } | null = null;

export function redditCredentials() {
  const overrides = getIntegrations().reddit;
  const clientId = overrides.clientId || process.env.REDDIT_CLIENT_ID || "";
  const clientSecret = overrides.clientSecret || process.env.REDDIT_CLIENT_SECRET || "";
  const userAgent =
    overrides.userAgent ||
    process.env.REDDIT_USER_AGENT ||
    "windows:community-intelligence:v1.0.0 (authorised read-only monitoring)";
  return {
    clientId,
    clientSecret,
    userAgent,
    approved: overrides.approved,
    configured: !!(clientId && clientSecret),
  };
}

async function getToken(): Promise<string> {
  const { clientId, clientSecret, userAgent } = redditCredentials();
  if (
    tokenCache &&
    tokenCache.clientId === clientId &&
    tokenCache.expiresAt > Date.now() + 30_000
  ) {
    return tokenCache.token;
  }
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetchWithTimeout(
    TOKEN_URL,
    {
      method: "POST",
      headers: {
        authorization: `Basic ${basic}`,
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": userAgent,
      },
      body: "grant_type=client_credentials",
    },
    15_000,
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Reddit OAuth failed (${res.status}): ${text.slice(0, 200)}`);
  }
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) throw new Error("Reddit OAuth returned no access token");
  tokenCache = {
    token: json.access_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
    clientId,
  };
  return tokenCache.token;
}

function parseSubreddit(source: ConnectorSource): string {
  const fromConfig = typeof source.config.subreddit === "string" ? source.config.subreddit : "";
  if (fromConfig) return fromConfig.replace(/^r\//i, "").replace(/[^A-Za-z0-9_]/g, "");
  if (source.url) {
    const m = source.url.match(/reddit\.com\/r\/([A-Za-z0-9_]+)/i);
    if (m) return m[1];
  }
  return "";
}

function parseQuery(source: ConnectorSource): string {
  const query =
    typeof source.config.query === "string" ? source.config.query.trim() : "";
  return query.slice(0, 200);
}

async function redditGet(path: string): Promise<Response> {
  const token = await getToken();
  const { userAgent } = redditCredentials();
  return fetchWithTimeout(`${API}${path}`, {
    headers: {
      authorization: `bearer ${token}`,
      "user-agent": userAgent,
    },
  });
}

function mapPost(post: RedditPost): NewItem {
  const permalink = post.permalink ?? "";
  const url = permalink ? `https://www.reddit.com${permalink}` : post.url ?? "";
  return {
    externalId: `t3_${post.id}`,
    url,
    title: (post.title ?? "").slice(0, 500),
    body: (post.selftext ?? "").slice(0, 20_000),
    author: post.author ?? null,
    community: post.subreddit ? `r/${post.subreddit}` : null,
    publishedAt: post.created_utc ? new Date(post.created_utc * 1000) : null,
    raw: { flair: post.link_flair_text ?? null, score: post.num_comments ?? null },
  };
}

export const redditConnector: Connector = {
  type: "reddit",
  label: "Reddit (official API)",
  description: "Monitor new posts and top comments in a subreddit via Reddit's OAuth API.",
  compliance:
    "Read-only via Reddit's official API. Reddit's terms require approval and written commercial permission before commercial data collection; rate limits are respected. No private communities, no scraping, no posting.",
  availability() {
    const { configured, approved } = redditCredentials();
    if (!configured) {
      return {
        available: false,
        status: "needs_credentials" as const,
        detail:
          "No Reddit credentials saved. Reddit now requires manual Data Access approval (self-service app creation is closed); save approved credentials in Settings → API keys & platform approvals.",
      };
    }
    if (!approved) {
      return {
        available: false,
        status: "needs_approval" as const,
        detail:
          "Reddit credentials are saved. Tick “Reddit commercial approval granted” in Settings once Reddit has approved commercial monitoring.",
      };
    }
    return {
      available: true,
      status: "connected" as const,
      detail: "OAuth credentials saved and commercial approval recorded.",
    };
  },
  async fetch(source: ConnectorSource, limit = 25): Promise<ConnectorOutcome> {
    const creds = redditCredentials();
    if (!creds.configured) {
      return {
        status: "skipped",
        items: [],
        sourceStatus: "needs_credentials",
        message:
          "Reddit credentials are not configured. Add them in Settings → API keys & platform approvals, then sync again.",
        statusDetail: "Waiting for Reddit OAuth credentials.",
      };
    }
    if (!creds.approved) {
      return {
        status: "skipped",
        items: [],
        sourceStatus: "needs_approval",
        message:
          "Reddit credentials are saved but commercial approval has not been recorded. Confirm approval in Settings before collecting.",
        statusDetail: "Awaiting recorded Reddit approval.",
      };
    }
    const subreddit = parseSubreddit(source);
    const query = parseQuery(source);
    if (!subreddit && !query) {
      return {
        status: "error",
        items: [],
        message: "Enter a topic to search, or a subreddit name (for example solarUK).",
        sourceStatus: "error",
      };
    }
    try {
      const limitParam = Math.min(limit, 50);
      const listingPath = query
        ? subreddit
          ? `/r/${subreddit}/search?q=${encodeURIComponent(query)}&restrict_sr=1&sort=new&type=link&limit=${limitParam}&raw_json=1`
          : `/search?q=${encodeURIComponent(query)}&sort=new&type=link&limit=${limitParam}&raw_json=1`
        : `/r/${subreddit}/new?limit=${limitParam}&raw_json=1`;
      const listingRes = await redditGet(listingPath);
      if (listingRes.status === 401) {
        return {
          status: "skipped",
          items: [],
          sourceStatus: "needs_credentials",
          message: "Reddit rejected the OAuth credentials.",
          statusDetail: "Authentication failed — check the app ID/secret.",
        };
      }
      if (listingRes.status === 403) {
        return {
          status: "skipped",
          items: [],
          sourceStatus: "needs_approval",
          message: "Reddit denied API access for this app. Commercial monitoring requires Reddit approval.",
          statusDetail: "Access denied by Reddit.",
        };
      }
      if (listingRes.status === 429) {
        return {
          status: "error",
          items: [],
          message: "Reddit rate limit reached. The next scheduled sync will retry automatically.",
          sourceStatus: "connected",
          statusDetail: "Rate limited; will retry.",
        };
      }
      if (!listingRes.ok) {
        return {
          status: "error",
          items: [],
          message: `Reddit returned HTTP ${listingRes.status}.`,
          sourceStatus: "error",
        };
      }
      const listing = (await listingRes.json()) as RedditListing;
      const posts = (listing.data?.children ?? [])
        .filter((c) => c.kind === "t3")
        .map((c) => c.data as RedditPost)
        .slice(0, limit);

      const items = posts.map(mapPost);

      // Fetch top-level comments for the newest few posts (rate-limit friendly).
      for (const item of items.slice(0, 8)) {
        const id = item.externalId.replace(/^t3_/, "");
        try {
          const commentsRes = await redditGet(`/comments/${id}?limit=20&sort=top&raw_json=1`);
          if (!commentsRes.ok) continue;
          const payload = (await commentsRes.json()) as [RedditListing, RedditListing];
          const children = payload?.[1]?.data?.children ?? [];
          const comments: NewComment[] = children
            .filter((c) => c.kind === "t1")
            .map((c) => {
              const d = c.data as unknown as {
                id: string;
                body?: string;
                author?: string;
                created_utc?: number;
              };
              return {
                externalId: `t1_${d.id}`,
                body: (d.body ?? "").slice(0, 5000),
                author: d.author ?? null,
                publishedAt: d.created_utc ? new Date(d.created_utc * 1000) : null,
              };
            })
            .filter((c) => c.body && c.body !== "[deleted]");
          item.comments = comments;
        } catch {
          // A failed comment fetch must not fail the whole source.
        }
        await new Promise((r) => setTimeout(r, 250));
      }

      return { status: "ok", items, sourceStatus: "connected", statusDetail: `OAuth connected · r/${subreddit}` };
    } catch (error) {
      return {
        status: "error",
        items: [],
        sourceStatus: "error",
        message: error instanceof Error ? error.message : "Reddit request failed",
      };
    }
  },
};
