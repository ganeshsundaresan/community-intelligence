import { forumConnector, facebookConnector } from "./facebook";
import { importConnector } from "./import";
import { redditArchiveConnector } from "./reddit-archive";
import { redditConnector } from "./reddit";
import { redditRssConnector } from "./reddit-rss";
import { rssConnector } from "./rss";
import type { Connector } from "./types";

const connectors: Record<string, Connector> = {
  rss: rssConnector,
  reddit: redditConnector,
  reddit_rss: redditRssConnector,
  reddit_archive: redditArchiveConnector,
  import: importConnector,
  facebook: facebookConnector,
  forum: forumConnector,
};

export function getConnector(type: string): Connector {
  const connector = connectors[type];
  if (!connector) throw new Error(`No connector registered for source type: ${type}`);
  return connector;
}

export function listConnectors(): Connector[] {
  return Object.values(connectors);
}

export type SourceSuggestion = {
  type: string;
  name: string;
  identifier: string;
  url?: string;
  rationale: string;
  status: "connected" | "needs_credentials" | "needs_approval";
  statusDetail: string;
};

const SOLAR_SUGGESTIONS: Omit<SourceSuggestion, "status" | "statusDetail">[] = [
  {
    type: "reddit_archive",
    name: "Reddit — r/solar",
    identifier: "solar",
    rationale: "Newest public posts and comments via the public archive — no login or approval.",
  },
  {
    type: "reddit_archive",
    name: "Reddit — r/solarUK",
    identifier: "solarUK",
    rationale: "UK solar and battery discussions — public archive, no login.",
  },
  {
    type: "rss",
    name: "PV Magazine",
    identifier: "https://www.pv-magazine.com/feed/",
    url: "https://www.pv-magazine.com/feed/",
    rationale: "Global solar and storage news — verified working feed.",
  },
  {
    type: "rss",
    name: "Energy-Storage.News",
    identifier: "https://www.energy-storage.news/feed/",
    url: "https://www.energy-storage.news/feed/",
    rationale: "Battery and energy-storage market news — verified working feed.",
  },
  {
    type: "rss",
    name: "Renewables Now (renews.biz)",
    identifier: "https://www.renews.biz/feed/",
    url: "https://www.renews.biz/feed/",
    rationale: "Renewable-energy industry news — verified working feed.",
  },
  {
    type: "rss",
    name: "Renewable Energy World",
    identifier: "https://www.renewableenergyworld.com/feed/",
    url: "https://www.renewableenergyworld.com/feed/",
    rationale: "Global renewables news for market context — verified working feed.",
  },
  {
    type: "rss",
    name: "Google News — solar battery",
    identifier:
      "https://news.google.com/rss/search?q=solar+battery&hl=en-GB&gl=GB&ceid=GB:en",
    url: "https://news.google.com/rss/search?q=solar+battery&hl=en-GB&gl=GB&ceid=GB:en",
    rationale: "Topic-based news feed; works for any topic.",
  },
];

export function discoverSources(industry: string): SourceSuggestion[] {
  const candidates = industry.toLowerCase().includes("solar") ? SOLAR_SUGGESTIONS : [];
  return candidates.map((c) => {
    const connector = getConnector(c.type);
    const availability = connector.availability();
    return {
      ...c,
      status: availability.status,
      statusDetail: availability.detail,
    };
  });
}
