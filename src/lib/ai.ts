import { z } from "zod";
import { localEmbedding, l2Normalise } from "./vector";

const AI_BASE_URL = (process.env.AI_BASE_URL ?? "https://api.openai.com/v1").replace(
  /\/$/,
  "",
);
const AI_KEY = process.env.AI_API_KEY ?? process.env.OPENAI_API_KEY ?? "";
const CHAT_MODEL = process.env.AI_MODEL ?? "gpt-4o-mini";
const EMBEDDING_MODEL = process.env.AI_EMBEDDING_MODEL ?? "text-embedding-3-small";
const TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS ?? 60_000);

export function aiConfigured(): boolean {
  return AI_KEY.length > 0;
}

export function aiEngineName(): "openai" | "heuristic" {
  return aiConfigured() ? "openai" : "heuristic";
}

export function aiModelName(): string {
  return aiConfigured() ? CHAT_MODEL : "local-heuristic-v1";
}

async function fetchWithRetry(
  path: string,
  body: unknown,
  attempts = 3,
): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${AI_BASE_URL}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${AI_KEY}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (res.status === 429 || res.status >= 500) {
        const text = await res.text();
        throw new Error(`AI provider ${res.status}: ${text.slice(0, 300)}`);
      }
      if (!res.ok) {
        const text = await res.text();
        throw new AiFatalError(`AI provider ${res.status}: ${text.slice(0, 300)}`);
      }
      return await res.json();
    } catch (error) {
      lastError = error;
      if (error instanceof AiFatalError || attempt === attempts) break;
      await new Promise((r) => setTimeout(r, 800 * 2 ** (attempt - 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AI request failed");
}

export class AiFatalError extends Error {}

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("AI returned invalid JSON");
  }
}

/**
 * Calls the configured LLM and validates the structured JSON response.
 * Throws on failure so callers can fall back to the deterministic engine.
 */
export async function chatJson<T>(
  args: {
    system: string;
    user: string;
    schema: z.ZodType<T>;
    temperature?: number;
    maxTokens?: number;
  },
): Promise<T> {
  if (!aiConfigured()) throw new Error("AI is not configured");
  const raw = (await fetchWithRetry("/chat/completions", {
    model: CHAT_MODEL,
    temperature: args.temperature ?? 0.2,
    max_tokens: args.maxTokens ?? 1200,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: args.system },
      { role: "user", content: args.user },
    ],
  })) as { choices?: { message?: { content?: string } }[] };
  const content = raw.choices?.[0]?.message?.content;
  if (!content) throw new Error("AI returned an empty response");
  return args.schema.parse(extractJson(content));
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (!aiConfigured()) return texts.map((t) => localEmbedding(t));
  const raw = (await fetchWithRetry("/embeddings", {
    model: EMBEDDING_MODEL,
    input: texts,
  })) as { data?: { embedding: number[] }[] };
  const embeddings = raw.data?.map((d) => d.embedding);
  if (!embeddings || embeddings.length !== texts.length) {
    throw new Error("Embedding provider returned an unexpected payload");
  }
  // The vector column is fixed at 1536 dims; pad/truncate defensively.
  return embeddings.map((e) => l2Normalise(fitDimensions(e)));
}

export async function embedText(text: string): Promise<number[]> {
  const [embedding] = await embedTexts([text]);
  return embedding;
}

export function fitDimensions(vec: number[], dimensions = 1536): number[] {
  if (vec.length === dimensions) return vec;
  if (vec.length > dimensions) return vec.slice(0, dimensions);
  return [...vec, ...new Array(dimensions - vec.length).fill(0)];
}
