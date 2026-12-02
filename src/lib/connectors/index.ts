import { forumConnector, facebookConnector } from "./facebook";
import { importConnector } from "./import";
import { redditConnector } from "./reddit";
import { rssConnector } from "./rss";
import type { Connector } from "./types";

const connectors: Record<string, Connector> = {
  rss: rssConnector,
  reddit: redditConnector,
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
    type: "reddit",
    name: "r/solarUK",
    identifier: "solarUK",
    url: "https://www.reddit.com/r/solarUK/",
    rationale: "UK homeowners discussing quotes, installers, SEG and battery choices.",
  },
  {
    type: "reddit",
    name: "r/solar",
    identifier: "solar",
    url: "https://www.reddit.com/r/solar/",
    rationale: "Large international community — useful for product and fault patterns.",
  },
  {
    type: "rss",
    name: "Solar Power Portal",
    identifier: "https://www.solarpowerportal.co.uk/rss",
    url: "https://www.solarpowerportal.co.uk/rss",
    rationale: "UK solar industry news and policy updates.",
  },
  {
    type: "rss",
    name: "Renewable Energy World",
    identifier: "https://www.renewableenergyworld.com/feed/",
    url: "https://www.renewableenergyworld.com/feed/",
    rationale: "Global renewables news for market context.",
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
