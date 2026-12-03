import { afterEach, describe, expect, it, vi } from "vitest";
import { aiConfig, extractJson, fitDimensions } from "./ai";

describe("ai config fallbacks", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses the provider default when AI_BASE_URL is an empty string", () => {
    vi.stubEnv("AI_PROVIDER", "gemini");
    vi.stubEnv("AI_BASE_URL", "");
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("AI_MODEL", "");
    vi.stubEnv("AI_EMBEDDING_MODEL", "");

    const config = aiConfig();
    expect(config.baseUrl).toBe("https://generativelanguage.googleapis.com/v1beta/openai");
    expect(config.chatModel).toBe("gemini-3.5-flash-lite");
    expect(config.embeddingModel).toBe("gemini-embedding-001");
  });

  it("keeps an explicit base URL", () => {
    vi.stubEnv("AI_PROVIDER", "compatible");
    vi.stubEnv("AI_BASE_URL", "http://127.0.0.1:11434/v1");
    vi.stubEnv("AI_API_KEY", "test-key");

    expect(aiConfig().baseUrl).toBe("http://127.0.0.1:11434/v1");
  });
});

describe("extractJson", () => {
  it("parses plain JSON", () => {
    expect(extractJson('{"answerable":true,"answer":"Hello"}')).toEqual({
      answerable: true,
      answer: "Hello",
    });
  });

  it("parses JSON wrapped in markdown fences", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });

  it("finds the first balanced object inside prose (small local models)", () => {
    const text = 'Here is my analysis:\n{"category":"Solar panels","score":85}\nHope that helps!';
    expect(extractJson(text)).toEqual({ category: "Solar panels", score: 85 });
  });

  it("handles braces and escaped quotes inside strings", () => {
    const text = '{"answer":"Use {braces} and \\"quotes\\" carefully","n":2} trailing';
    expect(extractJson(text)).toEqual({
      answer: 'Use {braces} and "quotes" carefully',
      n: 2,
    });
  });

  it("skips an unparseable block and finds a later valid one", () => {
    const text = 'Note {not json} then {"ok":true}';
    expect(extractJson(text)).toEqual({ ok: true });
  });

  it("throws when no JSON object exists", () => {
    expect(() => extractJson("No JSON here, sorry.")).toThrow(/invalid JSON/);
  });
});

describe("fitDimensions", () => {
  it("pads 768-dim local-model embeddings to the 1536 vector column", () => {
    const vec = fitDimensions(new Array(768).fill(0.1));
    expect(vec).toHaveLength(1536);
    expect(vec[1535]).toBe(0);
  });
});
