import { describe, expect, it } from "vitest";
import { parseCsv, parseImportText } from "./import";

describe("CSV import", () => {
  it("parses quotes, commas and embedded newlines", () => {
    const rows = parseCsv('title,body\n"Battery, advice?","Line one\nLine two"\n"Second",Plain');
    expect(rows).toHaveLength(3);
    expect(rows[1][0]).toBe("Battery, advice?");
    expect(rows[1][1]).toBe("Line one\nLine two");
  });

  it("maps CSV rows to normalised items", () => {
    const items = parseImportText(
      'title,body,url,author,community,date\n"Battery advice?","Which battery for a 4-bed?","https://example.com/t/1","alex","r/solarUK","2026-01-02"',
      "csv",
    );
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Battery advice?");
    expect(items[0].url).toBe("https://example.com/t/1");
    expect(items[0].community).toBe("r/solarUK");
    expect(items[0].publishedAt?.getFullYear()).toBe(2026);
  });
});

describe("JSON import", () => {
  it("accepts an array and derives stable external ids", () => {
    const text = JSON.stringify([
      { title: "Solar quote", body: "Is £12k reasonable?", url: "https://example.com/1" },
      { title: "Inverter fault", body: "Error 09 on Solax", url: "https://example.com/2" },
    ]);
    const first = parseImportText(text, "json");
    const second = parseImportText(text, "json");
    expect(first).toHaveLength(2);
    expect(first[0].externalId).toBe(second[0].externalId);
  });

  it("accepts { items: [...] } and skips empty rows", () => {
    const items = parseImportText(JSON.stringify({ items: [{ title: "A", body: "B" }, {}] }), "json");
    expect(items).toHaveLength(1);
  });

  it("imports comments from a licensed export", () => {
    const items = parseImportText(
      JSON.stringify([
        {
          title: "Battery thread",
          body: "Which battery?",
          comments: [
            "We went with a 5kWh unit.",
            { body: "Check the warranty terms.", author: "sam", publishedAt: "2026-01-02" },
          ],
        },
      ]),
      "json",
    );
    expect(items[0].comments).toHaveLength(2);
    expect(items[0].comments?.[1]).toMatchObject({ body: "Check the warranty terms.", author: "sam" });
  });

  it("parses a JSON comments column from CSV", () => {
    const items = parseImportText(
      'title,body,comments\n"Thread","Body","[""First comment"",""Second comment""]"',
      "csv",
    );
    expect(items[0].comments).toHaveLength(2);
  });

  it("rejects invalid JSON shapes", () => {
    expect(() => parseImportText(JSON.stringify({ nope: true }), "json")).toThrow();
  });
});
