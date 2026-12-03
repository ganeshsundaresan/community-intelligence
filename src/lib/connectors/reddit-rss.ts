import { fetchWithTimeout } from "../urls";
import { parseFeed } from "./rss";
import type { Connector, ConnectorOutcome, ConnectorSource } from "./types";

export function redditFeedUrl(source: ConnectorSource): string {
  const sub =
    (typeof source.config.subreddit === "string" ? source.config.subreddit : "") ||
    source.url?.match(/reddit\.com\/r\/([A-Za-z0-9_]+)/i)?.[1] ||
    "";
  return sub
    ? `https://old.reddit.com/r/${sub.replace(/^r\//i, "")}/new/.rss`
    : "";
}

/**
 * Reddit public Atom feed. No OAuth app required, read-only, posts only
 * (comments are not in the feed). Reddit's terms still apply, and commercial
 * monitoring requires Reddit's permission; this is not a bypass of the API.
 */
export const redditRssConnector: Connector = {
  type: "reddit_rss",
  label: "Reddit public RSS (no OAuth)",
  description:
    "Live posts from a public subreddit Atom feed. No credentials required; comments are not included.",
  compliance:
    "Public Atom feed fetched from old.reddit.com. Read-only, no private communities, no rate-limit bypass. Reddit's terms still apply and commercial monitoring requires Reddit's approval.",
  availability() {
    return {
      available: true,
      status: "connected",
      detail:
        "Public Atom feed — no OAuth app required. Posts only; commercial use still needs Reddit approval.",
    };
  },
  async fetch(source: ConnectorSource, limit = 40): Promise<ConnectorOutcome> {
    const feedUrl = redditFeedUrl(source);
    if (!feedUrl) {
      return {
        status: "error",
        items: [],
        sourceStatus: "error",
        message: "Enter a subreddit name (for example solar or solarUK).",
      };
    }
    try {
      const res = await fetchWithTimeout(feedUrl, {
        headers: {
          accept: "application/atom+xml, application/rss+xml, */*",
        },
      });
      if (res.status === 429) {
        return {
          status: "error",
          items: [],
          sourceStatus: "connected",
          statusDetail: "Reddit rate limited this feed; will retry.",
          message:
            "Reddit rate-limited the public feed. The next scheduled sync will retry automatically.",
        };
      }
      if (!res.ok) {
        return {
          status: "error",
          items: [],
          sourceStatus: "error",
          message: `Reddit feed returned HTTP ${res.status}. Check the subreddit name or try again later.`,
        };
      }
      const contentType = res.headers.get("content-type") ?? "";
      const xml = await res.text();
      if (!/xml|atom|rss/i.test(contentType) || !/<(feed|rss)[\s>]/i.test(xml.slice(0, 2000))) {
        return {
          status: "error",
          items: [],
          sourceStatus: "error",
          message:
            "Reddit returned an HTML page instead of a feed (it blocks feed requests from this server). Use the official Reddit OAuth connector instead.",
        };
      }
      const items = await parseFeed(xml, feedUrl);
      return {
        status: "ok",
        items: items.slice(0, limit),
        sourceStatus: "connected",
        statusDetail: "Public Atom feed · live posts",
      };
    } catch (error) {
      return {
        status: "error",
        items: [],
        sourceStatus: "error",
        message: error instanceof Error ? error.message : "Reddit feed request failed",
      };
    }
  },
};
