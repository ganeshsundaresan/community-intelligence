import { z } from "zod";
import { aiConfigured, aiModelName, chatJson } from "./ai";

export const SOLAR_CATEGORIES = [
  "Solar panels",
  "Home battery storage",
  "Hybrid inverters",
  "Solar installation",
  "Solar installation costs",
  "Electricity bills",
  "Energy tariffs",
  "Export tariffs and SEG",
  "EV charging",
  "Solar maintenance",
  "Solar panel faults",
  "Battery degradation",
  "Warranty questions",
  "Government incentives",
  "Planning permission",
  "Solar financing",
  "Installer recommendations",
  "Customer complaints",
];

const asString = (value: unknown, fallback = "", max = 600): string =>
  typeof value === "string" ? value.trim().slice(0, max) : fallback;

const asStringArray = (value: unknown, max = 8): string[] => {
  const raw = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,;]/)
      : [];
  return raw
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().slice(0, 120))
    .slice(0, max);
};

const asNumber = (value: unknown, fallback = 0): number => {
  const n = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
  return Number.isFinite(n) ? n : fallback;
};

const lowerEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(
    (value) => (typeof value === "string" ? value.trim().toLowerCase() : value),
    z.enum(values),
  );

const clamp01 = (value: unknown): number => {
  let n = asNumber(value, 0);
  if (n > 1) n = n / 100;
  return Math.max(0, Math.min(1, n));
};

const questionItemSchema = z.object({
  text: z.preprocess((v) => asString(v, "", 500), z.string().min(8).max(500)),
  category: z.preprocess((v) => asString(v, "", 120), z.string().max(120)),
  priority: lowerEnum(["high", "medium", "low"] as const),
});

export const analysisSchema = z.object({
  category: z.preprocess(
    (v) => asString(v, "General", 120) || "General",
    z.string().min(1).max(120),
  ),
  topics: z.preprocess((v) => asStringArray(v, 6), z.array(z.string().min(1).max(80)).max(6)),
  sentiment: lowerEnum(["positive", "neutral", "negative", "mixed"] as const),
  sentimentScore: z.preprocess(
    (v) => Math.max(-1, Math.min(1, asNumber(v, 0))),
    z.number().min(-1).max(1),
  ),
  urgency: lowerEnum(["high", "medium", "low"] as const),
  relevance: z.preprocess(clamp01, z.number().min(0).max(1)),
  purchaseIntent: z.preprocess(clamp01, z.number().min(0).max(1)),
  summary: z.preprocess((v) => asString(v, "", 600), z.string().max(600)),
  isQuestion: z.preprocess((v) => {
    if (typeof v === "boolean") return v;
    if (typeof v === "string") return ["true", "yes", "1"].includes(v.trim().toLowerCase());
    return false;
  }, z.boolean()),
  questions: z.preprocess(
    (v) =>
      (Array.isArray(v) ? v : [])
        .filter(
          (item): item is Record<string, unknown> =>
            !!item && typeof item === "object" && typeof (item as Record<string, unknown>).text === "string",
        )
        .slice(0, 5),
    z.array(questionItemSchema).max(5),
  ),
  problem: z.preprocess(
    (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 400) : null),
    z.string().max(400).nullable(),
  ),
  products: z.preprocess((v) => asStringArray(v), z.array(z.string().max(120)).max(8)),
  brands: z.preprocess((v) => asStringArray(v), z.array(z.string().max(120)).max(8)),
  competitors: z.preprocess((v) => asStringArray(v), z.array(z.string().max(120)).max(8)),
  opportunityLevel: lowerEnum(["high", "medium", "low"] as const),
  opportunityScore: z.preprocess((v) => {
    let n = asNumber(v, 0);
    if (n > 0 && n <= 1) n = n * 100;
    return Math.max(0, Math.min(100, Math.round(n)));
  }, z.number().int().min(0).max(100)),
  opportunityReasons: z.preprocess(
    (v) => asStringArray(v, 5),
    z.array(z.string().max(200)).max(5),
  ),
  recommendedAction: z.preprocess((v) => asString(v, "", 400), z.string().max(400)),
});

export type AnalysisResult = z.infer<typeof analysisSchema>;

export type AnalysisInput = {
  title: string;
  body: string;
  community?: string | null;
  keywords: string[];
  categories: string[];
  competitors: string[];
  projectName: string;
  industry: string;
};

const CATEGORY_RULES: Record<string, string[]> = {
  "Solar panels": ["solar panel", "pv ", "photovoltaic", "panel", "panels"],
  "Home battery storage": ["battery", "storage", "batteries", "powerwall", "home battery"],
  "Hybrid inverters": ["hybrid inverter", "inverter", "microinverter"],
  "Solar installation": ["install", "installation", "installer", "fitted", "fitting", "mcs"],
  "Solar installation costs": ["cost", "price", "quote", "quotation", "how much", "£", "expensive", "cheap"],
  "Electricity bills": ["electricity bill", "energy bill", "bill", "kwh", "standing charge"],
  "Energy tariffs": ["tariff", "economy 7", "economy 10", "agile", "octopus", "supplier", "rate"],
  "Export tariffs and SEG": ["seg", "export tariff", "smart export", "export rate", "feed-in"],
  "EV charging": ["ev charger", "ev charging", "car charger", "zappi", "ohme", "electric car", "electric vehicle"],
  "Solar maintenance": ["maintenance", "service", "cleaning", "cleaned", "annual check"],
  "Solar panel faults": ["fault", "error", "not working", "broken", "offline", "fuse", "tripped", "faulty", "shutdown"],
  "Battery degradation": ["degradation", "capacity loss", "soh", "state of health", "warranty capacity"],
  "Warranty questions": ["warranty", "guarantee", "covered", "claim"],
  "Government incentives": ["grant", "scheme", "subsidy", "vat", "zero vat", "government", "eco4", "bus"],
  "Planning permission": ["planning permission", "planning", "conservation area", "listed building"],
  "Solar financing": ["finance", "financing", "loan", "lease", "0%", "monthly payment"],
  "Installer recommendations": ["recommend", "recommendation", "installer near", "reputable", "trusted installer", "which installer"],
  "Customer complaints": ["complaint", "complain", "terrible", "awful", "scam", "cowboy", "refund", "ombudsman", "took months"],
};

const POSITIVE_WORDS = [
  "great", "brilliant", "excellent", "happy", "love", "saving", "saved", "recommend",
  "good", "fantastic", "works well", "impressed", "worth it", "no issues", "helpful",
];
const NEGATIVE_WORDS = [
  "bad", "terrible", "awful", "hate", "scam", "fault", "broken", "problem",
  "issue", "complaint", "expensive", "disappointed", "angry", "refund", "cowboy",
  "not working", "failed", "useless", "waste", "mis-sold", "misled",
];
const URGENT_WORDS = ["urgent", "asap", "emergency", "not working", "fault", "danger", "fire", "shut down", "offline", "leak"];
const QUESTION_STARTERS =
  /^(how|what|which|why|when|where|who|can|could|should|would|will|is|are|do|does|did|any|anyone|has|have|am i|is it|are there)\b/i;
const BRANDS = [
  "Tesla", "Powerwall", "GivEnergy", "Solax", "Fox ESS", "Sigenergy", "Enphase",
  "Huawei", "Growatt", "Sungrow", "SolarEdge", "Alpha ESS", "Pylontech", "Victron",
  "Octopus", "British Gas", "E.ON", "OVO", "EDF", "Scottish Power", "Sunsynk", "Sofar",
  "Birdseye", "Green Energy", "Project Solar", "EE Renewables",
];

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function looksLikeQuestion(text: string): boolean {
  const t = text.trim();
  if (t.length < 10) return false;
  if (t.includes("?")) return true;
  return QUESTION_STARTERS.test(t) && t.split(/\s+/).length >= 4;
}

export function extractQuestionSentences(text: string, limit = 4): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of sentences(text)) {
    if (!looksLikeQuestion(s)) continue;
    const cleaned = s.replace(/^[>*-]\s*/, "").trim();
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned.slice(0, 500));
    if (out.length >= limit) break;
  }
  return out;
}

function inferCategory(text: string, categories: string[]): string {
  if (categories.length === 0) return "General";
  const lower = text.toLowerCase();
  let best = categories[0];
  let bestScore = 0;
  for (const category of categories) {
    const rules = CATEGORY_RULES[category] ?? category.toLowerCase().split(/\s+/);
    let score = 0;
    for (const rule of rules) {
      if (lower.includes(rule)) score += rule.length > 6 ? 2 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = category;
    }
  }
  return best;
}

function scoreSentiment(text: string): { sentiment: AnalysisResult["sentiment"]; score: number } {
  const lower = text.toLowerCase();
  let pos = 0;
  let neg = 0;
  for (const w of POSITIVE_WORDS) if (lower.includes(w)) pos++;
  for (const w of NEGATIVE_WORDS) if (lower.includes(w)) neg++;
  if (pos === 0 && neg === 0) return { sentiment: "neutral", score: 0 };
  const score = Math.max(-1, Math.min(1, (pos - neg) / Math.max(3, pos + neg)));
  if (pos > 0 && neg > 0) return { sentiment: "mixed", score };
  return { sentiment: neg > 0 ? "negative" : "positive", score };
}

export function heuristicAnalysis(input: AnalysisInput): AnalysisResult {
  const combined = `${input.title}. ${input.body}`.slice(0, 8000);
  const lower = combined.toLowerCase();
  const category = inferCategory(combined, input.categories);
  const { sentiment, score: sentimentScore } = scoreSentiment(combined);

  const questionSentences = extractQuestionSentences(combined);
  const isQuestion = questionSentences.length > 0;

  const intentPhrases = [
    "looking for", "recommend", "recommendation", "quote", "quotation", "how much",
    "cost", "price", "best ", "worth it", "worth installing", "compare", " vs ",
    "alternative", "buy", "purchase", "upgrade", "replace", "installer", "install",
    "should i", "is it worth", "any advice", "suggestions", "help me choose",
  ];
  let intentHits = 0;
  for (const p of intentPhrases) if (lower.includes(p)) intentHits++;
  const urgencyHits = URGENT_WORDS.filter((w) => lower.includes(w)).length;

  const keywordHits = input.keywords.filter(
    (k) => k.trim() && lower.includes(k.toLowerCase()),
  ).length;

  const purchaseIntent = Math.min(1, intentHits / 5 + (isQuestion ? 0.15 : 0));
  let urgency: AnalysisResult["urgency"] = "low";
  if (urgencyHits >= 2) urgency = "high";
  else if (urgencyHits === 1) urgency = "medium";

  const relevance = Math.min(
    1,
    0.35 + keywordHits * 0.15 + (category !== "General" ? 0.2 : 0) + (isQuestion ? 0.1 : 0),
  );

  let opportunityScore = Math.round(
    purchaseIntent * 65 + (urgency === "high" ? 15 : urgency === "medium" ? 7 : 0) + relevance * 10,
  );
  if (category === "Customer complaints") opportunityScore += 8;
  opportunityScore = Math.max(5, Math.min(99, opportunityScore));
  const opportunityLevel: AnalysisResult["opportunityLevel"] =
    opportunityScore >= 65 ? "high" : opportunityScore >= 40 ? "medium" : "low";

  const reasons: string[] = [];
  if (intentHits > 0) reasons.push(`Purchase-intent language detected (${intentHits} signal${intentHits > 1 ? "s" : ""}).`);
  if (isQuestion) reasons.push("Contains a direct question a business could answer.");
  if (urgency !== "low") reasons.push(`Urgency signals: ${urgency}.`);
  if (category === "Customer complaints") reasons.push("Complaint thread — a helpful, non-promotional reply can build trust.");
  if (keywordHits > 0) reasons.push(`Matches ${keywordHits} of your monitored keywords.`);
  if (reasons.length === 0) reasons.push("Relevant industry discussion with no strong buying signal.");

  const competitors = input.competitors.filter((c) => c && lower.includes(c.toLowerCase()));
  const brands = BRANDS.filter((b) => lower.includes(b.toLowerCase()));
  const products: string[] = [];
  for (const [name, rules] of Object.entries(CATEGORY_RULES)) {
    if (rules.some((r) => lower.includes(r)) && name !== category) products.push(name);
  }

  const questions = questionSentences.map((text) => ({
    text,
    category,
    priority: (opportunityScore >= 65 ? "high" : opportunityScore >= 40 ? "medium" : "low") as
      | "high"
      | "medium"
      | "low",
  }));

  const summary =
    combined.replace(/\s+/g, " ").trim().slice(0, 280) +
    (combined.length > 280 ? "…" : "");

  const rec =
    opportunityLevel === "high"
      ? "Review this thread and draft a helpful, sourced answer in the Response Studio."
      : opportunityLevel === "medium"
        ? "Monitor the thread; add it to your content backlog if the question repeats."
        : "No immediate action. Keep monitoring for repeats.";

  return {
    category,
    topics: Array.from(new Set([category, ...products])).slice(0, 6),
    sentiment,
    sentimentScore,
    urgency,
    relevance,
    purchaseIntent,
    summary,
    isQuestion,
    questions,
    problem: /problem|issue|fault|not working|broken|struggl/i.test(combined)
      ? category
      : null,
    products: products.slice(0, 8),
    brands,
    competitors,
    opportunityLevel,
    opportunityScore,
    opportunityReasons: reasons.slice(0, 5),
    recommendedAction: rec,
  };
}

const ANALYSIS_SYSTEM = `You are the analysis engine of a B2B community-intelligence platform.
You read one public discussion (and, when present, its parent context) and return STRICT JSON only.

Rules:
- Base every field only on the supplied text. Never invent facts, prices, specifications or identities.
- Do not infer personal or sensitive characteristics (health, finances, ethnicity, politics, sexuality, location beyond what is written).
- "category" MUST be one of the supplied categories. If the supplied list is empty, choose a short, specific category that fits the content.
- "topics" should be short, content-derived labels (not generic filler).
- "opportunityScore" 0-100 measures business value: clear purchase intent, request for recommendations/quotes, urgent pain, or a question the business can credibly answer. Explain the score in "opportunityReasons".
- "relevance" and "purchaseIntent" are 0-1.
- "questions" only contains questions actually asked in the text (verbatim or lightly cleaned). Do not fabricate questions.
- "competitors" only names from the supplied competitor list that appear in the text.
- "recommendedAction" is operational advice for the business (max 2 sentences), never an instruction to spam.
- Response JSON shape:
{"category":"","topics":[""],"sentiment":"positive|neutral|negative|mixed","sentimentScore":0,"urgency":"high|medium|low","relevance":0,"purchaseIntent":0,"summary":"","isQuestion":true,"questions":[{"text":"","category":"","priority":"high|medium|low"}],"problem":null,"products":[""],"brands":[""],"competitors":[""],"opportunityLevel":"high|medium|low","opportunityScore":0,"opportunityReasons":[""],"recommendedAction":""}`;

export type AnalyseOutcome = {
  result: AnalysisResult;
  engine: "openai" | "heuristic";
  model: string;
  fallbackReason?: string;
};

export async function analyseDiscussion(input: AnalysisInput): Promise<AnalyseOutcome> {
  const heuristic = heuristicAnalysis(input);
  if (!aiConfigured()) {
    return { result: heuristic, engine: "heuristic", model: aiModelName() };
  }
  try {
    const user = JSON.stringify({
      project: input.projectName,
      industry: input.industry,
      categories: input.categories.length ? input.categories : SOLAR_CATEGORIES,
      monitoredKeywords: input.keywords,
      competitorWatchlist: input.competitors,
      community: input.community ?? null,
      title: input.title,
      body: input.body.slice(0, 7000),
    });
    const result = await chatJson({
      system: ANALYSIS_SYSTEM,
      user,
      schema: analysisSchema,
      temperature: 0.1,
      maxTokens: 1400,
    });
    // Guard against invented competitors; only enforce categories when the
    // workspace has defined its own taxonomy.
    const allowed = input.categories;
    if (allowed.length > 0 && !allowed.includes(result.category)) {
      result.category = heuristic.category;
    }
    if (!result.category?.trim()) result.category = "General";
    result.competitors = result.competitors.filter((c) =>
      input.competitors.some((x) => x.toLowerCase() === c.toLowerCase()),
    );
    return { result, engine: "openai", model: aiModelName() };
  } catch (error) {
    console.warn("[analysis] LLM failed, falling back to heuristic:", error);
    return {
      result: heuristic,
      engine: "heuristic",
      model: "local-heuristic-v1",
      fallbackReason: error instanceof Error ? error.message : "Unknown AI error",
    };
  }
}
