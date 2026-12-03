import { fetchWithTimeout } from "../urls";
import type { Connector, ConnectorOutcome, ConnectorSource, NewComment, NewItem } from "./types";

/**
 * Read-only access to a public Reddit archive (Arctic Shift).
 *
 * Reddit's public JSON endpoints now return 403 for unauthenticated clients and
 * the Responsible Builder Policy requires approval for API apps, so this is the
 * keyless route that still returns current public posts and comments.
 * It is a third-party archive, not Reddit's official API; Reddit's terms still
 * apply and commercial use may require Reddit's written permission.
 *
 * The archive has no site-wide keyword search and r/all is not indexed, so a
 * topic-only source discovers relevant subreddits by name prefix, pulls their
 * newest posts, and filters locally.
 */
const API = "https://arctic-shift.photon-reddit.com";
const REQUEST_SPACING_MS = process.env.NODE_ENV === "test" ? 0 : 1_200;
const MAX_COMMENT_POSTS = 5;
const MAX_DISCOVERED_SUBREDDITS = 4;
const MIN_SUBSCRIBERS = 500;
const DISCOVERY_TTL_MS = 30 * 60 * 1000;
const GET_RETRIES = process.env.NODE_ENV === "test" ? 0 : 1;

type ArchivePost = {
  id: string;
  title?: string;
  selftext?: string;
  author?: string | null;
  subreddit?: string;
  permalink?: string;
  url?: string;
  created_utc?: number;
  num_comments?: number;
  score?: number;
  link_flair_text?: string | null;
};

type ArchiveComment = {
  id: string;
  body?: string;
  author?: string | null;
  created_utc?: number;
};

type ArchiveSubreddit = {
  display_name?: string;
  subscribers?: number;
  over18?: boolean;
};

type ArchiveResponse<T> = { data?: T[] | null; error?: string | null };

const discoveryCache = new Map<string, { at: number; subreddits: string[] }>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function archiveSubreddit(source: ConnectorSource): string {
  const fromConfig = typeof source.config.subreddit === "string" ? source.config.subreddit : "";
  if (fromConfig) return fromConfig.replace(/^r\//i, "").replace(/[^A-Za-z0-9_]/g, "");
  if (source.url) {
    return source.url.match(/reddit\.com\/r\/([A-Za-z0-9_]+)/i)?.[1] ?? "";
  }
  return "";
}

export function archiveQuery(source: ConnectorSource): string {
  return typeof source.config.query === "string" ? source.config.query.trim().slice(0, 200) : "";
}

function topicTerms(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 1))];
}

async function archiveGet(path: string, retries = GET_RETRIES): Promise<Response> {
  let response = await fetchWithTimeout(
    `${API}${path}`,
    {
      headers: {
        accept: "application/json",
        "user-agent": "community-intelligence/0.1 (read-only public archive)",
      },
    },
    30_000,
  );
  // Arctic Shift returns 422 "Timeout. Maybe slow down a bit" under load.
  for (let attempt = 0; attempt < retries && response.status === 422; attempt++) {
    await sleep(2_000 * (attempt + 1));
    response = await fetchWithTimeout(
      `${API}${path}`,
      {
        headers: {
          accept: "application/json",
          "user-agent": "community-intelligence/0.1 (read-only public archive)",
        },
      },
      30_000,
    );
  }
  return response;
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    if (body?.error) return body.error;
  } catch {
    /* non-JSON error body */
  }
  return `Archive returned HTTP ${res.status}.`;
}

/** Find public subreddits whose names start with the topic's strongest words. */
export async function discoverSubreddits(query: string): Promise<string[]> {
  const key = query.toLowerCase();
  const cached = discoveryCache.get(key);
  if (cached && Date.now() - cached.at < DISCOVERY_TTL_MS) return cached.subreddits;

  const words = [...topicTerms(query)].sort((a, b) => b.length - a.length).slice(0, 2);
  const found = new Map<string, number>();
  for (const word of words) {
    if (word.length < 3) continue;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await archiveGet(
          `/api/subreddits/search?subreddit_prefix=${encodeURIComponent(word)}&limit=25&sort_type=subscribers&sort=desc`,
        );
        if (res.status === 429 && attempt === 0) {
          const reset = Number(res.headers.get("x-ratelimit-reset") ?? "3");
          await sleep(Math.min(Math.max(reset, 1), 10) * 1_000);
          continue;
        }
        if (res.ok) {
          const payload = (await res.json()) as ArchiveResponse<ArchiveSubreddit>;
          for (const subreddit of payload.data ?? []) {
            const name = subreddit.display_name ?? "";
            const subscribers = subreddit.subscribers ?? 0;
            if (!name || subreddit.over18 || subscribers < MIN_SUBSCRIBERS) continue;
            found.set(name, Math.max(found.get(name) ?? 0, subscribers));
          }
        }
      } catch {
        // Try the next topic word.
      }
      break;
    }
    if (words.length > 1) await sleep(1_000);
  }

  const subreddits = [...found.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_DISCOVERED_SUBREDDITS)
    .map(([name]) => name);
  // Do not cache a failure: an empty result is usually a rate limit and should retry next sync.
  if (subreddits.length > 0) discoveryCache.set(key, { at: Date.now(), subreddits });
  return subreddits;
}

function mapPost(post: ArchivePost): NewItem {
  const permalink = post.permalink ?? "";
  const url = permalink
    ? `https://www.reddit.com${permalink}`
    : post.url ?? `https://www.reddit.com/r/${post.subreddit ?? ""}/comments/${post.id}/`;
  return {
    externalId: `t3_${post.id}`,
    url,
    title: (post.title ?? "").slice(0, 500),
    body: (post.selftext ?? "").replace(/^\[(removed|deleted)\]$/i, "").slice(0, 20_000),
    author: post.author ?? null,
    community: post.subreddit ? `r/${post.subreddit}` : null,
    publishedAt: post.created_utc ? new Date(post.created_utc * 1000) : null,
    raw: {
      source: "arctic-shift",
      flair: post.link_flair_text ?? null,
      score: post.score ?? null,
      numComments: post.num_comments ?? null,
    },
  };
}

function mapComment(comment: ArchiveComment): NewComment | null {
  const body = (comment.body ?? "").trim();
  if (!body || body === "[deleted]" || body === "[removed]") return null;
  return {
    externalId: `t1_${comment.id}`,
    body: body.slice(0, 5000),
    author: comment.author ?? null,
    publishedAt: comment.created_utc ? new Date(comment.created_utc * 1000) : null,
  };
}

function haystack(post: ArchivePost): string {
  return `${post.title ?? ""}\n${post.selftext ?? ""}`.toLowerCase();
}

/** Prefer posts containing every topic word; relax to any word only if none match. */
export function filterByTopic(posts: ArchivePost[], terms: string[]): ArchivePost[] {
  if (terms.length === 0) return posts;
  if (terms.length === 1) return posts.filter((post) => haystack(post).includes(terms[0]));
  const strict = posts.filter((post) => terms.every((term) => haystack(post).includes(term)));
  return strict.length > 0
    ? strict
    : posts.filter((post) => terms.some((term) => haystack(post).includes(term)));
}

export const redditArchiveConnector: Connector = {
  type: "reddit_archive",
  label: "Reddit public archive (no login)",
  description:
    "Monitor new public posts and top comments by subreddit, or by topic across relevant subreddits, through a public Reddit archive API. No OAuth app or approval needed.",
  compliance:
    "Read-only public archive data (Arctic Shift). Posts and comments are public; no private communities, no login cookies, no rate-limit bypass. This is not Reddit's official API — Reddit's terms still apply and commercial monitoring may require Reddit's written permission.",
  availability() {
    return {
      available: true,
      status: "connected",
      detail:
        "Public archive — no login required. Topic sources discover relevant subreddits automatically. New posts appear within minutes; score and comment counts can lag for the first ~36 hours.",
    };
  },
  async fetch(source: ConnectorSource, limit = 25): Promise<ConnectorOutcome> {
    const configuredSubreddit = archiveSubreddit(source);
    const query = archiveQuery(source);
    if (!configuredSubreddit && query.length < 2) {
      return {
        status: "error",
        items: [],
        sourceStatus: "error",
        message:
          "Enter a topic (for example skincare, perfume or cycling) or a subreddit name (for example solarUK).",
        statusDetail: "A topic or subreddit is required.",
      };
    }
    if (configuredSubreddit && !/^[A-Za-z0-9_]{2,60}$/.test(configuredSubreddit)) {
      return {
        status: "error",
        items: [],
        sourceStatus: "error",
        message: "Enter a valid subreddit name (letters, numbers and underscores).",
      };
    }

    const limitParam = Math.max(1, Math.min(limit, 100));
    const terms = topicTerms(query);
    let subreddits: string[] = configuredSubreddit ? [configuredSubreddit] : [];
    let discovered = false;

    try {
      if (subreddits.length === 0) {
        subreddits = await discoverSubreddits(query);
        discovered = true;
        if (subreddits.length === 0) {
          return {
            status: "error",
            items: [],
            sourceStatus: "error",
            message: `No public subreddits matched “${query}” (or the archive was busy). Try a broader topic, retry shortly, or name a subreddit directly.`,
            statusDetail: "No matching subreddits found; will retry.",
          };
        }
      }

      // Fetch a wider window than needed so local topic filtering has material.
      const perSubreddit = discovered
        ? Math.min(100, Math.max(10, Math.ceil((limitParam * 2) / subreddits.length)))
        : terms.length > 0
          ? Math.min(Math.max(limitParam * 3, 25), 100)
          : limitParam;

      const collected: ArchivePost[] = [];
      let failures = 0;
      for (const subreddit of subreddits) {
        const params = new URLSearchParams({
          subreddit,
          limit: String(perSubreddit),
          sort: "desc",
        });
        const res = await archiveGet(`/api/posts/search?${params.toString()}`);
        if (res.status === 429) {
          const reset = res.headers.get("x-ratelimit-reset");
          return {
            status: "error",
            items: [],
            sourceStatus: "connected",
            statusDetail: reset
              ? `Archive rate limit — retry in ${reset}s.`
              : "Archive rate limit reached; the next sync will retry.",
            message:
              "The public Reddit archive rate-limited this request. The next scheduled sync will retry automatically.",
          };
        }
        if (!res.ok) {
          const detail = await readError(res);
          // One subreddit failing should not discard the others.
          if (/timeout/i.test(detail)) {
            failures++;
            await sleep(1_500);
            continue;
          }
          return {
            status: "error",
            items: [],
            sourceStatus: "error",
            message: `Reddit archive request failed: ${detail}`,
          };
        }
        const payload = (await res.json()) as ArchiveResponse<ArchivePost>;
        if (payload.error) {
          if (/timeout/i.test(payload.error)) {
            failures++;
            continue;
          }
          return {
            status: "error",
            items: [],
            sourceStatus: "error",
            message: `Reddit archive error: ${payload.error}`,
          };
        }
        collected.push(...(payload.data ?? []).filter((post) => post?.id));
        if (discovered) await sleep(REQUEST_SPACING_MS);
      }

      if (collected.length === 0 && failures > 0) {
        return {
          status: "error",
          items: [],
          sourceStatus: "error",
          message:
            "The public Reddit archive timed out for every requested subreddit. Try again shortly, use a smaller limit, or name a less busy subreddit.",
          statusDetail: "Archive query timed out; will retry.",
        };
      }

      const seen = new Set<string>();
      const unique: ArchivePost[] = [];
      for (const post of collected) {
        if (!post.id || seen.has(post.id)) continue;
        seen.add(post.id);
        unique.push(post);
      }
      const matching = filterByTopic(unique, terms)
        .sort((a, b) => (b.created_utc ?? 0) - (a.created_utc ?? 0))
        .slice(0, limitParam);
      const items = matching.map(mapPost);

      // Attach top comments for the newest few posts. A failed comment fetch
      // must never fail the whole source.
      const withComments = [
        ...items.filter((item) => Number(item.raw?.numComments ?? 0) > 0),
        ...items,
      ]
        .filter((item, index, arr) => arr.findIndex((x) => x.externalId === item.externalId) === index)
        .slice(0, MAX_COMMENT_POSTS);

      for (const item of withComments) {
        const id = item.externalId.replace(/^t3_/, "");
        try {
          const commentsRes = await archiveGet(
            `/api/comments/search?link_id=${encodeURIComponent(id)}&limit=20&sort=desc`,
          );
          if (commentsRes.ok) {
            const payloadComments = (await commentsRes.json()) as ArchiveResponse<ArchiveComment>;
            item.comments = (payloadComments.data ?? [])
              .map(mapComment)
              .filter((c): c is NewComment => c !== null);
          }
        } catch {
          // Skip comments for this post; posts still sync.
        }
        await sleep(REQUEST_SPACING_MS);
      }

      const scope = configuredSubreddit
        ? `r/${configuredSubreddit}`
        : `${subreddits.map((name) => `r/${name}`).join(", ")}`;
      return {
        status: "ok",
        items,
        sourceStatus: "connected",
        statusDetail: `Public archive · ${scope}${query ? ` · matching “${query}”` : ""}`,
      };
    } catch (error) {
      return {
        status: "error",
        items: [],
        sourceStatus: "error",
        message:
          error instanceof Error && error.name === "AbortError"
            ? "The public Reddit archive did not respond in time. The next sync will retry."
            : error instanceof Error
              ? error.message
              : "Reddit archive request failed",
      };
    }
  },
};
