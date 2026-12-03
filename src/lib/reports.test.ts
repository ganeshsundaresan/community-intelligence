import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { reportToCsv, reportToPdf, type ReportContent } from "./reports";

const content: ReportContent = {
  period: "weekly",
  periodStart: "2026-11-25T00:00:00.000Z",
  periodEnd: "2026-12-02T00:00:00.000Z",
  metrics: {
    newDiscussions: 12,
    questions: 5,
    highOpportunities: 2,
    competitorMentions: 3,
    newCommunities: 2,
  },
  sentiment: { positive: 5, neutral: 4, negative: 2, mixed: 1 },
  topQuestions: [{ text: 'Can I add a "battery" later?', count: 3, category: "Home battery storage" }],
  trendingTopics: [{ topic: "Home battery storage", count: 6 }],
  topCategories: [{ category: "Home battery storage", count: 6 }],
  topCommunities: [{ community: "r/solarUK", count: 8 }],
  competitors: [{ name: "GivEnergy", mentions: 3, negative: 1 }],
  opportunities: [{ title: "Installer request", score: 82, level: "high", url: "https://example.com/t" }],
  recommendations: ["Publish a battery sizing guide."],
  generatedAt: "2026-12-02T00:00:00.000Z",
};

describe("report export", () => {
  it("escapes quotes and includes all sections", () => {
    const csv = reportToCsv(content);
    expect(csv).toContain('"Can I add a ""battery"" later?"');
    expect(csv).toContain('"Metrics","New discussions","12"');
    expect(csv).toContain('"Competitor","GivEnergy","3","1 negative"');
    expect(csv.split("\r\n").length).toBeGreaterThan(10);
  });

  it("renders the designed PDF without encoding or layout errors", async () => {
    const bytes = await reportToPdf({
      title: "Community Intel - weekly report",
      summary:
        "Installers are seeing steady demand for battery retrofits. Quote checks and SEG questions dominate the week, with GivEnergy and Tesla mentioned most often.",
      content,
    });
    expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });
});
