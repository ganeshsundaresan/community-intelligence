import * as cheerio from "cheerio";
import { sha256 } from "../crypto";
import { assertSafePublicUrl, fetchWithTimeout } from "../urls";
import type { Connector, ConnectorOutcome, ConnectorSource, NewItem } from "./types";

export function stripHtml(html: string): string {
  if (!html) return "";
  const $ = cheerio.load(html);
  $("script, style, noscript").remove();
  return $.root()
    .text()
    .replace(/\s+/g, " ")
    .trim();
}

function parseDate(value: string | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function parseFeed(xml: string, feedUrl: string): Promise<NewItem[]> {
  const $ = cheerio.load(xml, { xmlMode: true });
  const feedTitle = $("feed > title, channel > title").first().text().trim() || new URL(feedUrl).hostname;
  const items: NewItem[] = [];

  const push = (data: {
    title: string;
    link: string;
    body: string;
    author?: string;
    date?: string;
    guid?: string;
  }) => {
    const title = data.title.trim();
    if (!title) return;
    const url = data.link.trim() || feedUrl;
    const externalId = (data.guid || url || sha256(`${title}|${data.date ?? ""}`)).slice(0, 512);
    items.push({
      externalId,
      url,
      title: title.slice(0, 500),
      body: stripHtml(data.body).slice(0, 20_000),
      author: data.author?.trim() || null,
      community: feedTitle.slice(0, 200),
      publishedAt: parseDate(data.date),
    });
  };

  // RSS 2.0
  $("item").each((_, el) => {
    const item = $(el);
    const link =
      item.find("link").first().text().trim() ||
      item.find("guid").first().text().trim();
    push({
      title: item.find("title").first().text(),
      link,
      body:
        item.find("content\\:encoded").first().text() ||
        item.find("description").first().text() ||
        "",
      author: item.find("dc\\:creator").first().text() || item.find("author").first().text(),
      date:
        item.find("pubDate").first().text() ||
        item.find("dc\\:date").first().text() ||
        undefined,
      guid: item.find("guid").first().text() || link,
    });
  });

  // Atom
  $("entry").each((_, el) => {
    const entry = $(el);
    const links = entry.find("link");
    let link = "";
    links.each((__, l) => {
      const rel = $(l).attr("rel");
      if (!rel || rel === "alternate") link = $(l).attr("href") ?? link;
    });
    push({
      title: entry.find("title").first().text(),
      link,
      body: entry.find("content").first().text() || entry.find("summary").first().text() || "",
      author: entry.find("author > name").first().text(),
      date: entry.find("published").first().text() || entry.find("updated").first().text(),
      guid: entry.find("id").first().text() || link,
    });
  });

  return items;
}

export const rssConnector: Connector = {
  type: "rss",
  label: "RSS / Atom feed",
  description: "Any public RSS or Atom feed: news sites, blogs, forums with feeds.",
  compliance:
    "Public feed fetched on the publisher's terms. Respects the feed's published content; no paywall or access-control bypass.",
  availability() {
    return { available: true, status: "connected", detail: "Public feeds need no credentials." };
  },
  async fetch(source: ConnectorSource, limit = 40): Promise<ConnectorOutcome> {
    const rawUrl = source.url || (typeof source.config.feedUrl === "string" ? source.config.feedUrl : "");
    if (!rawUrl) {
      return { status: "error", items: [], message: "Add a feed URL to this source." };
    }
    const url = await assertSafePublicUrl(rawUrl);
    const res = await fetchWithTimeout(url.toString(), {
      headers: { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*" },
    });
    if (!res.ok) {
      return {
        status: "error",
        items: [],
        message: `Feed returned HTTP ${res.status}. Check the URL or that the feed is public.`,
        sourceStatus: "error",
        statusDetail: `HTTP ${res.status}`,
      };
    }
    const xml = await res.text();
    const parsed = await parseFeed(xml, url.toString());
    return { status: "ok", items: parsed.slice(0, limit) };
  },
};
