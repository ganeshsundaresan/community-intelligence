import { describe, expect, it } from "vitest";
import { cosine, localEmbedding, l2Normalise } from "./vector";

describe("local embeddings", () => {
  it("returns a deterministic 1536-dimension unit vector", () => {
    const a = localEmbedding("home battery storage and solar inverter");
    const b = localEmbedding("home battery storage and solar inverter");
    expect(a).toHaveLength(1536);
    expect(a).toEqual(b);
    const norm = Math.sqrt(a.reduce((sum, v) => sum + v * v, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it("scores related questions above unrelated ones", () => {
    const question = localEmbedding("Can I add a battery to an existing solar system?");
    const related = localEmbedding("Adding a battery to my existing solar panels — is it possible?");
    const unrelated = localEmbedding("Best electric car lease deals in London");
    expect(cosine(question, related)).toBeGreaterThan(0.45);
    expect(cosine(question, related)).toBeGreaterThan(cosine(question, unrelated));
  });

  it("handles empty vectors safely", () => {
    expect(cosine([], [1, 2])).toBe(0);
    expect(l2Normalise([0, 0])).toEqual([0, 0]);
  });
});
