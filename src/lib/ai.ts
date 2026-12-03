import { z } from "zod";
import { getIntegrations } from "./runtime-config";
import { localEmbedding, l2Normalise } from "./vector";

type Provider = "openai" | "xai" | "gemini" | "ollama" | "openrouter" | "compatible";

function resolveProvider(override?: string): Provider {
  const explicit = (override ?? process.env.AI_PROVIDER ?? "").toLowerCase();
  if (
    explicit === "openai" ||
    explicit === "xai" ||
    explicit === "gemini" ||
    explicit === "ollama" ||
    explicit === "openrouter" ||
    explicit === "compatible"
  ) {
    return explicit;
  }
  if (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY) return "gemini";
  if (process.env.XAI_API_KEY) return "xai";
  if (process.env.OPENROUTER_API_KEY) return "openrouter";
  if (process.env.OLLAMA_BASE_URL) return "ollama";
  if (process.env.AI_BASE_URL && !process.env.OPENAI_API_KEY) return "compatible";
  return "openai";
}

const DEFAULT_BASE_URL: Record<Provider, string> = {
  openai: "https://api.openai.com/v1",
  xai: "https://api.x.ai/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  ollama: process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1",
  openrouter: "https://openrouter.ai/api/v1",
  compatible: "https://api.openai.com/v1",
};

const DEFAULT_MODEL: Record<Provider, string> = {
  openai: "gpt-4o-mini",
  xai: "grok-4",
  gemini: "gemini-3.5-flash-lite",
  ollama: "qwen2.5:1.5b",
  openrouter: "google/gemini-2.5-flash",
  compatible: "gpt-4o-mini",
};

function resolvedAi() {
  const overrides = getIntegrations().ai;
  const provider = resolveProvider(overrides.provider);
  // Empty strings are common in env files and Settings; treat them as unset.
  // Using ?? here would turn AI_BASE_URL="" into a relative "/embeddings" URL.
  const baseUrl = (
    overrides.baseUrl ||
    process.env.AI_BASE_URL ||
    DEFAULT_BASE_URL[provider]
  ).replace(/\/$/, "");
  const key =
    overrides.apiKey ||
    process.env.AI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.XAI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.OPENROUTER_API_KEY ||
    (provider === "ollama" ? "ollama" : "");
  const chatModel =
    overrides.model || process.env.AI_MODEL || DEFAULT_MODEL[provider];
  const embeddingModel =
    overrides.embeddingModel ||
    process.env.AI_EMBEDDING_MODEL ||
    (provider === "ollama"
      ? "nomic-embed-text"
      : provider === "gemini"
        ? "gemini-embedding-001"
        : "text-embedding-3-small");
  const timeoutMs = Number(
    process.env.AI_TIMEOUT_MS || (provider === "ollama" ? 180_000 : 60_000),
  );
  const configured = provider === "ollama" ? true : key.length > 0;
  return { provider, baseUrl, key, chatModel, embeddingModel, timeoutMs, configured };
}

export function aiConfig() {
  const c = resolvedAi();
  return {
    provider: c.provider,
    baseUrl: c.baseUrl,
    chatModel: c.chatModel,
    embeddingModel: c.embeddingModel,
    configured: c.configured,
  };
}

export function aiConfigured(): boolean {
  return resolvedAi().configured;
}

export function aiEngineName(): "openai" | "heuristic" {
  return aiConfigured() ? "openai" : "heuristic";
}

export function aiModelName(): string {
  const c = resolvedAi();
  return c.configured ? `${c.provider}/${c.chatModel}` : "local-heuristic-v1";
}

function authHeaders(): Record<string, string> {
  const c = resolvedAi();
  if (c.provider === "ollama") return {};
  return { authorization: `Bearer ${c.key}` };
}

async function fetchWithRetry(
  path: string,
  body: unknown,
  attempts = resolvedAi().provider === "ollama" ? 1 : 3,
): Promise<unknown> {
  const c = resolvedAi();
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), c.timeoutMs);
    try {
      const res = await fetch(`${c.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...authHeaders(),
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

export function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?/i, "").replace(/```\s*$/, "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Small local models often wrap JSON in prose or emit several blocks.
    // Scan for the first balanced, parseable object instead of trusting the
    // last brace in the response.
    for (let start = 0; start < trimmed.length; start++) {
      if (trimmed[start] !== "{") continue;
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let i = start; i < trimmed.length; i++) {
        const ch = trimmed[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') inString = true;
        else if (ch === "{") depth++;
        else if (ch === "}") {
          depth--;
          if (depth === 0) {
            try {
              return JSON.parse(trimmed.slice(start, i + 1));
            } catch {
              break;
            }
          }
        }
      }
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
  const config = resolvedAi();
  let lastError: unknown;
  // Local/small models occasionally wrap JSON in prose or return the wrong
  // shape. Retry the generation once before falling back to extraction.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = (await fetchWithRetry("/chat/completions", {
        model: config.chatModel,
        temperature: args.temperature ?? 0.2,
        max_tokens: args.maxTokens ?? 1200,
        // Some OpenAI-compatible servers reject JSON mode; the retry omits it.
        ...(attempt === 0 ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: args.system },
          { role: "user", content: args.user },
        ],
      })) as { choices?: { message?: { content?: string } }[] };
      const content = raw.choices?.[0]?.message?.content;
      if (!content) throw new Error("AI returned an empty response");
      return args.schema.parse(extractJson(content));
    } catch (error) {
      lastError = error;
      const isBadRequest =
        error instanceof AiFatalError && /\b400\b/.test(error.message);
      if (error instanceof AiFatalError && !isBadRequest) throw error;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AI request failed");
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (!aiConfigured()) return texts.map((t) => localEmbedding(t));
  try {
    const raw = (await fetchWithRetry("/embeddings", {
      model: resolvedAi().embeddingModel,
      input: texts,
    })) as { data?: { embedding: number[] }[] };
    const embeddings = raw.data?.map((d) => d.embedding);
    if (!embeddings || embeddings.length !== texts.length) {
      throw new Error("Embedding provider returned an unexpected payload");
    }
    // The vector column is fixed at 1536 dims; pad/truncate defensively.
    return embeddings.map((e) => l2Normalise(fitDimensions(e)));
  } catch (error) {
    // Keep ingestion/retrieval working if the embedding endpoint is unavailable
    // (for example Ollama running without an embedding model pulled).
    console.warn("[ai] embedding provider failed, using local hash embeddings:", error);
    return texts.map((t) => localEmbedding(t));
  }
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
