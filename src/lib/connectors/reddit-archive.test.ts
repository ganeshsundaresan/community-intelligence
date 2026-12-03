import { afterEach, describe, expect, it, vi } from "vitest";
import { redditArchiveConnector } from "./reddit-archive";
import type { ConnectorSource } from "./types";

function source(config: Record<string, unknown> = {}, url: string | null = null): ConnectorSource {
  return { id: "source-1", type: "reddit_archive", name: "r/solar", url, config };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

const OTHER_POST = {
  id: "1ybother",
  title: "Panel cleaning tips",
  selftext: "How often should I clean them?",
  author: "cleaner",
  subreddit: "solar",
  permalink: "/r/solar/comments/1ybother/panel_cleaning/",
  created_utc: 1796280000,
  num_comments: 0,
  score: 2,
};

const POST = {
  id: "1ybhtie",
  title: "Sun Run has been offering free battery and solar addition?",
  selftext: "Is this a real offer?",
  author: "solarfan",
  subreddit: "solar",
  permalink: "/r/solar/comments/1ybhtie/sun_run_offer/",
  created_utc: 1796290000,
  num_comments: 20,
  score: 14,
  link_flair_text: "Advice Wtd / Project",
};

const COMMENT = {
  id: "abc123",
  body: "Sounds like a sales pitch.",
  author: "doubtful",
  created_utc: 1796290100,
};

describe("reddit archive connector", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps posts and attaches comments", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.includes("/api/posts/search")) return json({ data: [POST] });
        if (url.includes("/api/comments/search")) return json({ data: [COMMENT] });
        return json({ error: "unexpected" }, 500);
      }),
    );

    const outcome = await redditArchiveConnector.fetch(source({ subreddit: "solar" }), 10);

    expect(outcome.status).toBe("ok");
    expect(outcome.sourceStatus).toBe("connected");
    expect(outcome.items).toHaveLength(1);
    expect(outcome.items[0].externalId).toBe("t3_1ybhtie");
    expect(outcome.items[0].url).toBe("https://www.reddit.com/r/solar/comments/1ybhtie/sun_run_offer/");
    expect(outcome.items[0].community).toBe("r/solar");
    expect(outcome.items[0].comments?.[0].externalId).toBe("t1_abc123");
    expect(outcome.items[0].comments?.[0].body).toBe("Sounds like a sales pitch.");
    expect(calls[0]).toContain("subreddit=solar");
  });

  it("filters by topic locally instead of using the archive's slow keyword search", async () => {
    let captured = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        captured = String(input);
        return json({ data: [POST, OTHER_POST] });
      }),
    );

    const outcome = await redditArchiveConnector.fetch(
      source({ subreddit: "solar", query: "battery" }),
      10,
    );

    expect(captured).not.toContain("query=");
    expect(outcome.items).toHaveLength(1);
    expect(outcome.items[0].externalId).toBe("t3_1ybhtie");
    expect(outcome.statusDetail).toContain("matching “battery”");
  });

  it("does not cache an empty discovery result, so a busy archive is retried", async () => {
    let discoveryCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes("/api/subreddits/search")) {
          discoveryCalls++;
          return json({ data: [] });
        }
        return json({ data: [] });
      }),
    );

    const src = source({ query: "noncachedtopic" });
    await redditArchiveConnector.fetch(src, 5);
    await redditArchiveConnector.fetch(src, 5);

    expect(discoveryCalls).toBe(2);
  });

  it("requires a topic or a subreddit", async () => {
    const outcome = await redditArchiveConnector.fetch(source({}), 10);

    expect(outcome.status).toBe("error");
    expect(outcome.message).toContain("Enter a topic");
  });

  it("discovers subreddits for a topic, skips unsuitable ones, and merges newest posts", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.includes("/api/subreddits/search")) {
          return json({
            data: [
              { display_name: "SkincareAddiction", subscribers: 3_000_000 },
              { display_name: "skincare", subscribers: 500_000 },
              { display_name: "TinySub", subscribers: 10 },
              { display_name: "Over18", subscribers: 900_000, over18: true },
            ],
          });
        }
        if (url.includes("subreddit=SkincareAddiction")) {
          return json({
            data: [
              {
                id: "aaa",
                title: "Skincare routine for dry skin",
                selftext: "What order do I apply things?",
                subreddit: "SkincareAddiction",
                permalink: "/r/SkincareAddiction/comments/aaa/",
                created_utc: 1796290000,
                num_comments: 0,
              },
            ],
          });
        }
        if (url.includes("subreddit=skincare")) {
          return json({
            data: [
              {
                id: "bbb",
                title: "Is this skincare serum worth it?",
                selftext: "Ingredient list inside.",
                subreddit: "skincare",
                permalink: "/r/skincare/comments/bbb/",
                created_utc: 1796290100,
                num_comments: 3,
              },
            ],
          });
        }
        if (url.includes("/api/comments/search")) return json({ data: [] });
        return json({ data: [] });
      }),
    );

    const outcome = await redditArchiveConnector.fetch(source({ query: "skincare" }), 10);

    expect(outcome.status).toBe("ok");
    expect(outcome.items.map((item) => item.externalId)).toEqual(["t3_bbb", "t3_aaa"]);
    expect(outcome.statusDetail).toContain("r/SkincareAddiction");
    expect(outcome.statusDetail).toContain("r/skincare");
    expect(outcome.statusDetail).not.toContain("TinySub");
    expect(outcome.statusDetail).not.toContain("Over18");
    expect(calls.some((url) => url.includes("/api/subreddits/search"))).toBe(true);
  });

  it("reports rate limits as retryable and keeps the source connected", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({}, 429, { "x-ratelimit-reset": "12" })),
    );

    const outcome = await redditArchiveConnector.fetch(source({ subreddit: "solar" }), 10);

    expect(outcome.status).toBe("error");
    expect(outcome.sourceStatus).toBe("connected");
    expect(outcome.statusDetail).toContain("12s");
  });

  it("turns archive query timeouts into an actionable message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ error: "Timeout. Maybe slow down a bit" }, 422)),
    );

    const outcome = await redditArchiveConnector.fetch(source({ subreddit: "solar" }), 10);

    expect(outcome.status).toBe("error");
    expect(outcome.message).toContain("timed out");
  });
});
