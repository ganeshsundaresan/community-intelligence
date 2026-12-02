import type { Connector } from "./types";

/**
 * Facebook connector — deliberately non-collecting until an approved method exists.
 *
 * Meta's platform terms do not permit arbitrary group scraping. Access to Groups
 * requires the Groups API with app review and admin consent, and many groups are
 * not accessible at all. This connector never pretends otherwise; users can bring
 * permitted exports in through the import connector.
 */
export const facebookConnector: Connector = {
  type: "facebook",
  label: "Facebook (approval required)",
  description:
    "Meta-approved Page/Groups access only. Without an approved integration, use CSV/JSON import.",
  compliance:
    "No scraping of public or private Groups, no bypassing group permissions, no collection without Meta approval and admin consent. Use Meta's Groups API only after app review, or import data you are permitted to use.",
  availability() {
    return {
      available: false,
      status: "needs_approval",
      detail:
        "Facebook collection is unavailable until a Meta-approved access method is configured. Import lawfully obtained exports instead.",
    };
  },
  async fetch() {
    return {
      status: "skipped",
      items: [],
      sourceStatus: "needs_approval",
      message:
        "Facebook is not collecting data. This platform does not scrape Groups and requires Meta approval for any Page/Group integration.",
      statusDetail: "Awaiting a Meta-approved access method.",
    };
  },
};

export const forumConnector: Connector = {
  type: "forum",
  label: "Public forum (feed or import)",
  description:
    "Public forums are supported through their RSS feed or a lawful export. Generic scraping is not enabled.",
  compliance:
    "Uses a public feed or user-supplied export only. Respects the forum's terms and robots.txt; no login-walled or private content.",
  availability() {
    return {
      available: false,
      status: "needs_approval",
      detail:
        "Add the forum's public RSS feed as an RSS source, or import a lawful export. Generic forum scraping is intentionally not available.",
    };
  },
  async fetch() {
    return {
      status: "skipped",
      items: [],
      sourceStatus: "needs_approval",
      message:
        "Generic forum collection is not enabled. Use the forum's public RSS feed as an RSS source, or import permitted data.",
      statusDetail: "Use RSS or import.",
    };
  },
};
