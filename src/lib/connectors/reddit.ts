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

let tokenCache: { token: string; expiresAt: number } | null = null;

export function redditCredentials() {
  const clientId = process.env.REDDIT_CLIENT_ID ?? "";
  const clientSecret = process.env.REDDIT_CLIENT_SECRET ?? "";
  const userAgent =
    process.env.REDDIT_USER_AGENT ??
    "windows:community-intelligence:v1.0.0 (authorised read-only monitoring)";
  return { clientId, clientSecret, userAgent, configured: !!(clientId && clientSecret) };
}

async function getToken(): Promise<string> {
  if (tokenCache && tokenCache.expiresAt > Date.now() + 30_000) return tokenCache.token;
  const { clientId, clientSecret, userAgent } = redditCredentials();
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
    const { configured } = redditCredentials();
    return configured
      ? {
          available: true,
          status: "connected",
          detail: "OAuth client credentials detected.",
        }
      : {
          available: false,
          status: "needs_credentials",
          detail:
            "Set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET (Reddit app: type 'script'). Reddit also requires commercial-use approval for business monitoring.",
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
          "Reddit credentials are not configured. Add REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET, then sync again.",
        statusDetail: "Waiting for Reddit OAuth credentials and commercial approval.",
      };
    }
    const subreddit = parseSubreddit(source);
    if (!subreddit) {
      return {
        status: "error",
        items: [],
        message: "Enter a subreddit name (for example solarUK).",
        sourceStatus: "error",
      };
    }
    try {
      const listingRes = await redditGet(`/r/${subreddit}/new?limit=${Math.min(limit, 50)}&raw_json=1`);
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
          const payload = (await commentsRes.json()) as [RedditListing];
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
