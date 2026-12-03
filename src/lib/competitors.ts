import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { competitorMentions, competitors, discussions, projects } from "@/db/schema";

/**
 * Heuristic competitor discovery from monitored threads.
 *
 * Community posts name brands constantly. We look for repeated brand-like
 * tokens (CamelCase names, known solar brands, and "<Brand> inverter/battery/
 * panels" patterns), ignore generic words, and keep candidates that appear in
 * at least two threads. New candidates are stored with is_auto=true and their
 * mentions are attached so the Competitors page is useful immediately.
 */

const KNOWN_BRANDS = [
  "Tesla",
  "Powerwall",
  "GivEnergy",
  "SolarEdge",
  "Fox ESS",
  "Sunsynk",
  "Solax",
  "Growatt",
  "Enphase",
  "Huawei",
  "Sigenergy",
  "Octopus Energy",
  "British Gas",
  "E.ON",
  "OVO Energy",
  "EDF",
  "Scottish Power",
  "Lattafa",
  "Armaf",
  "Dior",
  "Chanel",
  "Tom Ford",
  "Creed",
  "Xerjoff",
  "Amouage",
  "Nishane",
  "Maison Francis Kurkdjian",
  "Parfums de Marly",
  "Initio",
  "Kilian",
];

const STOPWORDS = new Set(
  [
    "the", "this", "that", "these", "those", "and", "but", "for", "with", "from", "have", "has",
    "had", "was", "were", "will", "would", "should", "could", "can", "does", "did", "not", "you",
    "your", "our", "their", "they", "them", "there", "here", "what", "when", "where", "which",
    "who", "why", "how", "any", "anyone", "some", "all", "just", "very", "really", "also", "into",
    "about", "after", "before", "over", "under", "than", "then", "now", "new", "good", "best",
    "bad", "great", "need", "want", "looking", "recommend", "recommendations", "experience",
    "solar", "battery", "batteries", "panel", "panels", "inverter", "inverters", "installer",
    "installers", "installation", "quote", "quotes", "price", "prices", "cost", "system",
    "systems", "home", "house", "energy", "power", "electricity", "export", "import", "tariff",
    "uk", "england", "scotland", "wales", "ireland", "mcs", "seg", "dno", "kw", "kwh", "kwp",
    "recc", "ofgem", "government", "citizens", "advice", "trustmark",
    "bess", "ess", "vat", "roi", "nem", "nem3", "nema", "nec", "nsw", "ipp", "macse",
    "pw3", "eq5000", "discover", "shinephone", "baaja", "lcoe", "soc", "dod", "ems",
    "vpp", "der", "capex", "opex",
    "app", "app.", "reddit", "edit", "update", "question", "help", "thanks", "thank", "hello",
    "hi", "hey", "people", "someone", "anybody", "everyone", "opinions", "thoughts", "advice",
    "warranty", "warranties", "brand", "brands", "company", "companies", "model", "models",
    "perfume", "fragrance", "fragrances", "attar", "oud", "cologne", "spray", "bottle", "decant",
  ].map((w) => w.toLowerCase()),
);

type Hit = { discussionId: string; context: string; sentiment: "positive" | "neutral" | "negative" | "mixed" };
type Candidate = { name: string; hits: Hit[] };

function contextAround(text: string, needle: string): string {
  const index = text.toLowerCase().indexOf(needle.toLowerCase());
  if (index < 0) return text.slice(0, 220);
  const start = Math.max(0, index - 90);
  return text.slice(start, Math.min(text.length, index + needle.length + 130)).replace(/\s+/g, " ").trim();
}

function extractNames(text: string): string[] {
  const names = new Set<string>();

  for (const brand of KNOWN_BRANDS) {
    if (new RegExp(`\\b${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) {
      names.add(brand);
    }
  }

  // CamelCase brand-like tokens: GivEnergy, SolarEdge, FoxESS.
  for (const match of text.matchAll(/\b([A-Z][a-z0-9]*(?:[A-Z][a-z0-9]*)+)\b/g)) {
    names.add(match[1]);
  }

  // "<Brand> inverter/battery/panels" patterns.
  for (const match of text.matchAll(
    /\b([A-Z][A-Za-z0-9&.'-]{2,24})\s+(?:inverter|battery|batteries|panels?|powerwall|ess|hybrid|microinverter)\b/g,
  )) {
    names.add(match[1]);
  }

  return [...names];
}

const CANONICAL: Record<string, string> = {
  foxess: "Fox ESS",
  "fox ess": "Fox ESS",
  "tesla powerwall": "Powerwall",
};

function eligible(name: string, excluded: Set<string>): boolean {
  const trimmed = name.trim().replace(/[.,;:!?)]+$/, "");
  if (trimmed.length < 3 || trimmed.length > 40) return false;
  const lower = trimmed.toLowerCase();
  if (STOPWORDS.has(lower)) return false;
  if (excluded.has(lower)) return false;
  // Acronyms, regulation codes and model numbers are not brands.
  if (/\d/.test(trimmed)) return false;
  if (trimmed === trimmed.toUpperCase() && trimmed.length <= 8) return false;
  if (/^(the|my|our|your|this|that|any|all)$/i.test(trimmed)) return false;
  return true;
}

export async function discoverCompetitors(projectId: string): Promise<{ created: number; candidates: number }> {
  const db = getDb();
  const projectRows = await db
    .select({ keywords: projects.keywords, categories: projects.categories })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  const project = projectRows[0];
  if (!project) return { created: 0, candidates: 0 };

  const existingRows = await db
    .select({ name: competitors.name, aliases: competitors.aliases })
    .from(competitors)
    .where(eq(competitors.projectId, projectId));
  const excluded = new Set<string>();
  for (const row of existingRows) {
    excluded.add(row.name.toLowerCase());
    for (const alias of row.aliases) excluded.add(alias.toLowerCase());
  }
  for (const keyword of [...project.keywords, ...project.categories]) {
    const value = String(keyword).trim().toLowerCase();
    if (value) excluded.add(value);
  }

  const recent = await db
    .select({
      id: discussions.id,
      title: discussions.title,
      body: discussions.body,
      sentiment: discussions.sentiment,
    })
    .from(discussions)
    .where(eq(discussions.projectId, projectId))
    .orderBy(desc(discussions.fetchedAt))
    .limit(250);

  const found = new Map<string, Candidate>();
  for (const discussion of recent) {
    const text = `${discussion.title}\n${discussion.body}`;
    for (const rawName of extractNames(text)) {
      if (!eligible(rawName, excluded)) continue;
      const clean = rawName.trim().replace(/[.,;:!?)]+$/, "");
      const name = CANONICAL[clean.toLowerCase()] ?? clean;
      const key = name.toLowerCase();
      if (excluded.has(key)) continue;
      const candidate = found.get(key) ?? { name, hits: [] };
      candidate.hits.push({
        discussionId: discussion.id,
        context: contextAround(text, rawName),
        sentiment: discussion.sentiment ?? "neutral",
      });
      found.set(key, candidate);
    }
  }

  let created = 0;
  for (const candidate of found.values()) {
    if (candidate.hits.length < 2) continue;
    const inserted = await db
      .insert(competitors)
      .values({
        projectId,
        name: candidate.name,
        aliases: [],
        isAuto: true,
      })
      .returning({ id: competitors.id });
    const competitorId = inserted[0]?.id;
    if (!competitorId) continue;
    created++;
    const unique = new Map(candidate.hits.map((hit) => [hit.discussionId, hit]));
    for (const hit of unique.values()) {
      await db
        .insert(competitorMentions)
        .values({
          projectId,
          competitorId,
          discussionId: hit.discussionId,
          sentiment: hit.sentiment,
          context: hit.context.slice(0, 400),
        })
        .onConflictDoNothing();
    }
  }

  return { created, candidates: found.size };
}

/** Used by the UI refresh action to re-tag mentions after a manual competitor is added. */
export async function refreshCompetitorMentions(projectId: string): Promise<number> {
  const db = getDb();
  const rows = await db
    .select({ id: competitors.id, name: competitors.name, aliases: competitors.aliases })
    .from(competitors)
    .where(eq(competitors.projectId, projectId));
  const recent = await db
    .select({ id: discussions.id, title: discussions.title, body: discussions.body, sentiment: discussions.sentiment })
    .from(discussions)
    .where(eq(discussions.projectId, projectId))
    .orderBy(desc(discussions.fetchedAt))
    .limit(250);
  let added = 0;
  for (const competitor of rows) {
    const terms = [competitor.name, ...competitor.aliases].filter(Boolean);
    for (const discussion of recent) {
      const text = `${discussion.title}\n${discussion.body}`;
      const hit = terms.find((term) => text.toLowerCase().includes(term.toLowerCase()));
      if (!hit) continue;
      const inserted = await db
        .insert(competitorMentions)
        .values({
          projectId,
          competitorId: competitor.id,
          discussionId: discussion.id,
          sentiment: discussion.sentiment ?? "neutral",
          context: contextAround(text, hit).slice(0, 400),
        })
        .onConflictDoNothing()
        .returning({ id: competitorMentions.id });
      if (inserted.length) added++;
    }
  }
  return added;
}
