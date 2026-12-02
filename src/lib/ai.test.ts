import { describe, expect, it } from "vitest";
import { extractJson, fitDimensions } from "./ai";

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
