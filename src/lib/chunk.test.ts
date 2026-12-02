import { describe, expect, it } from "vitest";
import { chunkText } from "./chunk";

describe("chunkText", () => {
  it("keeps short documents as a single chunk", () => {
    const chunks = chunkText("A short paragraph about solar batteries. ".repeat(5));
    expect(chunks).toHaveLength(1);
    expect(chunks[0].index).toBe(0);
  });

  it("splits long text and respects the size budget approximately", () => {
    const paragraphs = Array.from({ length: 12 }, (_, i) =>
      `Paragraph ${i}. ${"This explains home battery sizing and inverter compatibility in detail. ".repeat(6)}`,
    ).join("\n\n");
    const chunks = chunkText(paragraphs, { size: 500, overlap: 50 });
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) expect(chunk.content.length).toBeLessThanOrEqual(560);
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
  });

  it("splits a single oversized paragraph with overlap", () => {
    const word = "battery ";
    const text = word.repeat(400);
    const chunks = chunkText(text, { size: 300, overlap: 50 });
    expect(chunks.length).toBeGreaterThan(1);
  });

  it("returns nothing for empty input", () => {
    expect(chunkText("   \n\n  ")).toEqual([]);
  });
});
