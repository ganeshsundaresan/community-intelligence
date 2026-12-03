import * as cheerio from "cheerio";
import { eq } from "drizzle-orm";
import { getDb } from "../db";
import { projects } from "../db/schema";
import { sha256 } from "./crypto";
import { fetchPage } from "./extract";
import { fetchWithTimeout } from "./urls";
import type { KnowledgeSource } from "./rag";

/**
 * Live web research used when the local knowledge base cannot answer.
 *
 * Search is keyless (DuckDuckGo HTML, with Bing as a fallback) and page
 * fetches reuse the knowledge-base extractor, including robots.txt and
 * SSRF checks. Results are cached in-process for a short period so repeat
 * drafts for the same question do not re-crawl the web.
 */

const SEARCH_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_RESULTS = 4;
const MAX_PAGES = 3;

type SearchResult = { title: string; url: string; snippet: string };
type WebResearch = { query: string; sources: KnowledgeSource[] };

const cache = new Map<string, { at: number; value: WebResearch }>();

function decodeDuckDuckGoUrl(href: string): string {
  try {
    const url = new URL(href, "https://duckduckgo.com");
    const target = url.searchParams.get("uddg");
    if (target) return decodeURIComponent(target);
    return url.toString();
  } catch {
    return "";
  }
}

function decodeBingUrl(href: string): string {
  try {
    const url = new URL(href, "https://www.bing.com");
    if (!/(^|\.)bing\.com$/i.test(url.hostname) || !url.pathname.startsWith("/ck/a")) {
      return url.toString();
    }
    const encoded = url.searchParams.get("u");
    if (encoded?.startsWith("a1")) {
      return Buffer.from(encoded.slice(2), "base64").toString("utf8");
    }
    return url.toString();
  } catch {
    return "";
  }
}

export async function searchWeb(query: string): Promise<SearchResult[]> {
  try {
    const ddg = await fetchWithTimeout(
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
      {
        headers: {
          accept: "text/html,application/xhtml+xml",
          "user-agent": SEARCH_USER_AGENT,
        },
      },
      15_000,
    );
    if (ddg.ok) {
      const $ = cheerio.load(await ddg.text());
      const results: SearchResult[] = [];
      $(".result").each((_, element) => {
        if ($(element).hasClass("result--ad")) return;
        const anchor = $(element).find(".result__a").first();
        const url = decodeDuckDuckGoUrl(anchor.attr("href") ?? "");
        const title = anchor.text().replace(/\s+/g, " ").trim();
        const snippet = $(element).find(".result__snippet").text().replace(/\s+/g, " ").trim();
        if (!url || !title || !/^https?:/i.test(url)) return;
        if (/(^|\.)duckduckgo\.com$/i.test(new URL(url).hostname)) return;
        results.push({ title, url, snippet });
      });
      if (results.length > 0) return dedupeResults(results);
    }
  } catch {
    // Fall through to Bing.
  }

  try {
    const bing = await fetchWithTimeout(
      `https://www.bing.com/search?q=${encodeURIComponent(query)}`,
      {
        headers: {
          accept: "text/html,application/xhtml+xml",
          "user-agent": SEARCH_USER_AGENT,
        },
      },
      15_000,
    );
    if (bing.ok) {
      const $ = cheerio.load(await bing.text());
      const results: SearchResult[] = [];
      $("li.b_algo").each((_, element) => {
        const anchor = $(element).find("h2 a").first();
        const url = decodeBingUrl(anchor.attr("href") ?? "");
        const title = anchor.text().replace(/\s+/g, " ").trim();
        const snippet = $(element).find(".b_caption p").text().replace(/\s+/g, " ").trim();
        if (!url || !title || !/^https?:/i.test(url)) return;
        results.push({ title, url, snippet });
      });
      return dedupeResults(results);
    }
  } catch {
    // No search provider available.
  }

  return [];
}

const STOPWORDS = new Set([
  "what", "which", "does", "your", "this", "that", "with", "from", "have", "about",
  "into", "over", "under", "than", "then", "when", "where", "why", "how", "are", "was",
  "were", "will", "would", "should", "could", "can", "for", "the", "and", "or", "an",
  "to", "of", "in", "on", "is", "it", "my", "our", "their", "best", "top", "good",
  "recommend", "recommended", "recommendations", "please", "anyone", "someone", "people",
  "need", "want", "looking", "things", "help", "advice", "opinion", "opinions", "thoughts",
  "experience", "there",
]);

export function relevanceTokens(value: string): string[] {
  return [
    ...new Set(
      value
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length >= 3 && !/^\d{4}$/.test(word) && !STOPWORDS.has(word)),
    ),
  ];
}

function matchedTokens(haystack: string, tokens: string[]): number {
  const text = haystack.toLowerCase();
  return tokens.reduce((count, token) => count + (text.includes(token) ? 1 : 0), 0);
}

/**
 * Pick the part of a page that best matches the question instead of always
 * sending the intro. This is what lets a brand list or a pricing paragraph
 * reach the model even when it appears halfway down the page.
 */
export function bestPassage(text: string, tokens: string[], maxLength = 1400): string {
  const parts = text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) return text.slice(0, maxLength);

  let bestIndex = 0;
  let bestScore = -1;
  parts.forEach((part, index) => {
    const score = matchedTokens(part, tokens);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });

  const window = parts.slice(bestIndex).join("\n\n");
  let result = window.length > 0 ? window : text;
  if (result.length > maxLength) {
    const cut = result.slice(0, maxLength);
    const end = Math.max(
      cut.lastIndexOf(". "),
      cut.lastIndexOf("! "),
      cut.lastIndexOf("? "),
    );
    result = end > maxLength * 0.6 ? cut.slice(0, end + 1) : cut;
  }
  return result;
}

function dedupeResults(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  const out: SearchResult[] = [];
  for (const result of results) {
    const key = result.url.replace(/[#?].*$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(result);
    if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

export async function researchQuestion(args: {
  projectId: string;
  question: string;
  discussionContext?: string;
}): Promise<WebResearch> {
  if (process.env.WEB_RESEARCH === "false") return { query: "", sources: [] };

  const question = args.question.replace(/\s+/g, " ").trim();
  if (question.length < 8) return { query: "", sources: [] };

  const key = `${args.projectId}:${question.toLowerCase()}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;

  let industry = "";
  try {
    const rows = await getDb()
      .select({ industry: projects.industry })
      .from(projects)
      .where(eq(projects.id, args.projectId))
      .limit(1);
    industry = rows[0]?.industry ?? "";
  } catch {
    // Search without project context.
  }

  // Keep the question generic across topics: industry words are treated as
  // context (and excluded from relevance scoring) rather than appended to
  // the search query.
  const industryTokens = new Set(relevanceTokens(industry));
  const queryTokens = relevanceTokens(question);
  const questionTokens = queryTokens.filter((token) => !industryTokens.has(token));
  const tokens = questionTokens.length > 0 ? questionTokens : queryTokens;
  const requiredMatches = tokens.length >= 2 ? 2 : 1;

  // Search engines do better with a keyword query than a full question.
  const searchTokens = queryTokens.length > 0 ? queryTokens : relevanceTokens(question);
  const query = (
    searchTokens.length >= 2
      ? searchTokens
      : [...searchTokens, ...industryTokens]
  )
    .slice(0, 10)
    .join(" ")
    .slice(0, 240);
  const results = await searchWeb(query || question.slice(0, 240));
  if (results.length === 0) return { query, sources: [] };

  const pages = await Promise.all(
    results.slice(0, MAX_PAGES).map(async (result) => {
      try {
        const page = await fetchPage(result.url);
        return {
          title: page.title || result.title,
          url: page.url || result.url,
          text: page.text,
        };
      } catch {
        return null;
      }
    }),
  );

  const scored = pages
    .filter((page): page is NonNullable<typeof page> => page !== null)
    .map((page) => ({
      ...page,
      matches: matchedTokens(`${page.title}\n${page.text}`, tokens),
    }))
    .filter((page) => page.text.length >= 200 && page.matches >= requiredMatches)
    .sort((a, b) => b.matches - a.matches)
    .slice(0, MAX_PAGES);

  const sources: KnowledgeSource[] = scored.map((page, index) => ({
    documentId: `web:${sha256(page.url).slice(0, 24)}`,
    title: page.title,
    url: page.url,
    snippet: bestPassage(page.text, tokens),
    score: Number((0.65 - index * 0.04).toFixed(3)),
  }));

  // If pages were blocked or unreadable, use only search snippets that pass
  // the same relevance threshold. Never pass an unrelated page to the model.
  if (sources.length === 0) {
    results
      .filter(
        (result) =>
          result.snippet.length >= 80 &&
          matchedTokens(`${result.title}\n${result.snippet}`, tokens) >= requiredMatches,
      )
      .slice(0, MAX_PAGES)
      .forEach((result, index) => {
        sources.push({
          documentId: `web:${sha256(result.url).slice(0, 24)}`,
          title: result.title,
          url: result.url,
          snippet: bestPassage(result.snippet, tokens, 900),
          score: Number((0.55 - index * 0.04).toFixed(3)),
        });
      });
  }

  if (sources.length === 0) return { query, sources: [] };
  const value = { query, sources };
  if (cache.size > 200) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}
