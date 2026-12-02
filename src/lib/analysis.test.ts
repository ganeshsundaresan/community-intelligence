import { describe, expect, it } from "vitest";
import {
  extractQuestionSentences,
  heuristicAnalysis,
  looksLikeQuestion,
  SOLAR_CATEGORIES,
  type AnalysisInput,
} from "./analysis";

const base: AnalysisInput = {
  title: "",
  body: "",
  keywords: ["solar", "battery"],
  categories: SOLAR_CATEGORIES,
  competitors: ["GivEnergy", "Tesla"],
  projectName: "Test solar",
  industry: "solar",
};

describe("question detection", () => {
  it("detects direct question sentences", () => {
    const text = "We have a 4kW system. Can I add a battery to my existing inverter? Any advice?";
    expect(extractQuestionSentences(text)).toEqual([
      "Can I add a battery to my existing inverter?",
      "Any advice?",
    ]);
  });

  it("does not treat normal statements as questions", () => {
    expect(looksLikeQuestion("We installed solar last year and it works well.")).toBe(false);
    expect(looksLikeQuestion("How much does a battery cost?")).toBe(true);
  });

  it("ignores very short fragments", () => {
    expect(looksLikeQuestion("Why?")).toBe(false);
  });
});

describe("heuristic analysis", () => {
  it("scores a request for installer recommendations as high intent", () => {
    const result = heuristicAnalysis({
      ...base,
      title: "Looking for a reputable solar installer in Manchester",
      body: "We've had two quotes and want a recommendation. We are looking for an MCS installer and a quote for 4kWp plus a battery.",
    });
    expect(result.purchaseIntent).toBeGreaterThan(0.5);
    expect(result.opportunityLevel).toBe("high");
    expect(result.opportunityScore).toBeGreaterThanOrEqual(65);
    expect(result.opportunityReasons.length).toBeGreaterThan(0);
    expect(result.isQuestion).toBe(false);
  });

  it("classifies battery questions into the right category", () => {
    const result = heuristicAnalysis({
      ...base,
      title: "Which home battery should I buy?",
      body: "How long does a solar battery last and is a 5kWh battery enough for a 4-bedroom house?",
    });
    expect(result.category).toBe("Home battery storage");
    expect(result.questions.length).toBeGreaterThanOrEqual(1);
    expect(result.isQuestion).toBe(true);
  });

  it("detects competitor names from the watchlist only", () => {
    const result = heuristicAnalysis({
      ...base,
      title: "GivEnergy vs Powerwall",
      body: "I am comparing a GivEnergy battery with a Tesla Powerwall. Sigenergy is not on the watchlist.",
    });
    expect(result.competitors).toContain("GivEnergy");
    expect(result.competitors).toContain("Tesla");
    expect(result.competitors).not.toContain("Sigenergy");
  });

  it("flags urgency and negative sentiment for faults", () => {
    const result = heuristicAnalysis({
      ...base,
      title: "Inverter fault 09 — system not working",
      body: "Our inverter is showing a fault and has been offline for days. This is terrible. The installer is not responding.",
    });
    expect(result.urgency).toBe("high");
    expect(result.sentiment).toBe("negative");
    expect(result.category).toBe("Solar panel faults");
  });

  it("supports non-solar topics without forcing solar categories", () => {
    const result = heuristicAnalysis({
      title: "Best moisturiser for dry skin?",
      body: "Looking for a fragrance-free moisturiser under £30. Any recommendations for sensitive skin?",
      keywords: ["moisturiser", "skincare"],
      categories: [],
      competitors: [],
      projectName: "Skincare",
      industry: "skincare",
    });
    expect(result.category).toBe("General");
    expect(result.isQuestion).toBe(true);
    expect(result.opportunityScore).toBeGreaterThan(20);
  });

  it("returns a low score for general industry discussion", () => {
    const result = heuristicAnalysis({
      ...base,
      title: "Solar panel recycling is improving",
      body: "New facilities are being built to recycle panels at end of life.",
    });
    expect(result.opportunityLevel).toBe("low");
    expect(result.opportunityScore).toBeLessThan(40);
  });
});
