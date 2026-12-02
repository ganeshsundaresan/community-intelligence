import * as cheerio from "cheerio";
import { assertSafePublicUrl, fetchWithTimeout } from "./urls";
import { robotsAllows } from "./robots";
import { HttpError } from "./http";

export type PageContent = { title: string; text: string; url: string };

export function htmlToText(html: string, fallbackTitle = ""): PageContent {
  const $ = cheerio.load(html);
  $("script, style, noscript, svg, iframe, form, nav, footer, header, aside").remove();
  const title =
    $("meta[property='og:title']").attr("content")?.trim() ||
    $("h1").first().text().trim() ||
    $("title").first().text().trim() ||
    fallbackTitle;
  const root = $("article").length ? $("article") : $("main").length ? $("main") : $("body");
  const text = root
    .find("h1, h2, h3, p, li, blockquote, td")
    .map((_, el) => $(el).text().replace(/\s+/g, " ").trim())
    .get()
    .filter((t) => t.length > 2)
    .join("\n\n")
    .slice(0, 200_000);
  return { title: title.slice(0, 300), text, url: "" };
}

export async function fetchPage(rawUrl: string): Promise<PageContent> {
  const url = await assertSafePublicUrl(rawUrl);
  const allowed = await robotsAllows(url);
  if (!allowed) throw new HttpError(422, `robots.txt disallows indexing ${url.pathname}`);
  const res = await fetchWithTimeout(url.toString(), {
    headers: { accept: "text/html,application/xhtml+xml,text/plain;q=0.8" },
  });
  if (!res.ok) throw new HttpError(422, `Page returned HTTP ${res.status}`);
  const contentType = res.headers.get("content-type") ?? "";
  if (!/text\/html|text\/plain|application\/xhtml/i.test(contentType)) {
    throw new HttpError(415, "That URL is not an HTML or text page. Upload a document instead.");
  }
  const body = await res.text();
  if (/xml/i.test(contentType) && /<urlset|<sitemapindex/i.test(body)) {
    throw new HttpError(400, "That looks like a sitemap. Enable the sitemap option.");
  }
  const parsed = htmlToText(body, url.hostname);
  if (parsed.text.length < 40) throw new HttpError(422, "No readable content was found on that page.");
  return { ...parsed, url: url.toString() };
}

export function sitemapUrls(xml: string, limit = 10): string[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const urls: string[] = [];
  $("loc").each((_, el) => {
    const loc = $(el).text().trim();
    if (/^https?:\/\//i.test(loc) && urls.length < limit) urls.push(loc);
  });
  return urls;
}

export async function extractPdf(buffer: ArrayBuffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });
  return Array.isArray(text) ? text.join("\n\n") : text;
}

export async function extractDocx(buffer: ArrayBuffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer: Buffer.from(buffer) });
  return result.value;
}
