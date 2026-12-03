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

  const query = `${question}${industry ? ` ${industry}` : ""}`.slice(0, 240);
  const results = await searchWeb(query);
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

  const sources: KnowledgeSource[] = [];
  for (const [index, page] of pages.entries()) {
    if (!page) continue;
    sources.push({
      documentId: `web:${sha256(page.url).slice(0, 24)}`,
      title: page.title,
      url: page.url,
      snippet: page.text.slice(0, 1200),
      score: Number((0.65 - index * 0.04).toFixed(3)),
    });
  }

  // If pages were blocked or unreadable, fall back to the search snippets.
  if (sources.length === 0) {
    results.slice(0, MAX_PAGES).forEach((result, index) => {
      if (result.snippet.length < 80) return;
      sources.push({
        documentId: `web:${sha256(result.url).slice(0, 24)}`,
        title: result.title,
        url: result.url,
        snippet: result.snippet.slice(0, 900),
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
