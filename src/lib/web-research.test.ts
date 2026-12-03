import { afterEach, describe, expect, it, vi } from "vitest";
import { bestPassage, relevanceTokens, searchWeb } from "./web-research";

const DDG = `<!doctype html><html><body>
  <div class="result result--ad"><a class="result__a" href="https://advert.example">Advert</a></div>
  <div class="result">
    <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fenergysavingtrust.org.uk%2Fenergy-at-home%2Fsolar-panels%2F">Solar panels guide</a>
    <a class="result__snippet">Check the quote, warranty and installer certification.</a>
  </div>
  <div class="result">
    <a class="result__a" href="https://www.gov.uk/guidance/smart-export-guarantee">Smart Export Guarantee</a>
    <div class="result__snippet">How exported electricity is paid for.</div>
  </div>
</body></html>`;

const BING = `<!doctype html><html><body>
  <li class="b_algo">
    <h2><a href="https://example.com/solar-quote-guide">How to check a solar quote</a></h2>
    <div class="b_caption"><p>Ask for an itemised quote and compare warranties.</p></div>
  </li>
</body></html>`;

describe("web relevance", () => {
  it("keeps topic words and drops question words, years and stopwords", () => {
    const tokens = relevanceTokens(
      "Which solar panel brands does Which? recommend in 2026?",
    );
    expect(tokens).toEqual(expect.arrayContaining(["solar", "panel", "brands"]));
    expect(tokens).not.toContain("which");
    expect(tokens).not.toContain("recommend");
    expect(tokens).not.toContain("2026");
  });
});

describe("web relevance", () => {
  it("picks the passage that answers the question, not the intro", () => {
    const text = [
      "Attar is a concentrated perfume oil with a long history.",
      "The best attar brands for men include Amouage, Ajmal and Swiss Arabian. Expect to pay GBP 40 to GBP 200.",
      "Shipping and returns vary by retailer.",
    ].join("\n\n");
    const passage = bestPassage(text, ["attar", "brands", "men"]);
    expect(passage).toContain("Amouage, Ajmal and Swiss Arabian");
    expect(passage).not.toContain("concentrated perfume oil");
  });
});

describe("web search", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses DuckDuckGo results and resolves redirect URLs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(DDG, { status: 200, headers: { "content-type": "text/html" } })),
    );

    const results = await searchWeb("solar quote");

    expect(results).toHaveLength(2);
    expect(results[0].title).toBe("Solar panels guide");
    expect(results[0].url).toBe(
      "https://energysavingtrust.org.uk/energy-at-home/solar-panels/",
    );
    expect(results[0].snippet).toContain("warranty");
    expect(results.some((result) => result.title === "Advert")).toBe(false);
  });

  it("falls back to Bing when DuckDuckGo returns no results", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("duckduckgo.com")) {
          return new Response("<html><body></body></html>", { status: 200 });
        }
        return new Response(BING, { status: 200, headers: { "content-type": "text/html" } });
      }),
    );

    const results = await searchWeb("solar quote");

    expect(results).toHaveLength(1);
    expect(results[0].url).toBe("https://example.com/solar-quote-guide");
  });
});
