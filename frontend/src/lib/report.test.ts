import { describe, expect, it } from "vitest";

import {
  barClass,
  candidateLabel,
  evidenceClass,
  evidenceLabel,
  formatScore,
  hasScoringAnchors,
  quoteMatchLabel,
  recommendationClass,
  recommendationLabel,
  scoreBand,
  scoreClass,
  tickClass,
  turnsLabel,
} from "@/lib/report";

describe("score formatting", () => {
  it("always rounds to one decimal", () => {
    expect(formatScore(3.666)).toBe("3.7");
    expect(formatScore(4)).toBe("4.0");
    expect(formatScore(2.04)).toBe("2.0");
  });

  it("maps scores onto the 1-2 red, 3 amber, 4-5 green bands", () => {
    expect(scoreBand(1)).toBe("low");
    expect(scoreBand(2.9)).toBe("low");
    expect(scoreBand(3)).toBe("mid");
    expect(scoreBand(3.9)).toBe("mid");
    expect(scoreBand(4)).toBe("high");
    expect(scoreBand(5)).toBe("high");
  });

  it("uses matching colours for chips, bars and tick labels", () => {
    expect(scoreClass(1)).toContain("red");
    expect(scoreClass(3)).toContain("amber");
    expect(scoreClass(5)).toContain("emerald");
    expect(barClass(2)).toContain("red");
    expect(barClass(3)).toContain("amber");
    expect(barClass(4)).toContain("emerald");
    expect(tickClass(2)).toContain("red");
    expect(tickClass(3)).toContain("amber");
    expect(tickClass(4)).toContain("emerald");
  });
});

describe("recommendations", () => {
  it("capitalises known recommendation values", () => {
    expect(recommendationLabel("strong-hire")).toBe("Strong hire");
    expect(recommendationLabel("no-hire")).toBe("No hire");
    expect(recommendationLabel("inconclusive")).toBe("Inconclusive");
    expect(recommendationLabel(null)).toBe("—");
  });

  it("uses a muted chip for inconclusive reports", () => {
    expect(recommendationClass("inconclusive")).toContain("slate");
    expect(recommendationClass("hire")).toContain("emerald");
    expect(recommendationClass("maybe")).toContain("amber");
  });
});

describe("labels", () => {
  it("writes turns with correct plurals", () => {
    expect(turnsLabel(1)).toBe("1 turn");
    expect(turnsLabel(4)).toBe("4 turns");
    expect(turnsLabel(4, 10)).toBe("4 / 10 turns");
  });

  it("prefers a candidate name, then email, then Not invited", () => {
    expect(candidateLabel("Ada Lovelace", "ada@example.com")).toBe(
      "Ada Lovelace",
    );
    expect(candidateLabel("  ", "ada@example.com")).toBe("ada@example.com");
    expect(candidateLabel()).toBe("Not invited");
  });
});

describe("evidence and anchors", () => {
  it("detects scoring anchors only when at least one anchor has text", () => {
    expect(hasScoringAnchors(null)).toBe(false);
    expect(hasScoringAnchors({})).toBe(false);
    expect(
      hasScoringAnchors({ score_1: " ", score_3: "", score_5: "" }),
    ).toBe(false);
    expect(
      hasScoringAnchors({
        score_1: "No API contract.",
        score_3: "Basic API design.",
        score_5: "Strong API design.",
      }),
    ).toBe(true);
    expect(hasScoringAnchors({ score_5: "Strong API design." })).toBe(true);
  });

  it("labels and colours matched versus unmatched quotes", () => {
    expect(evidenceLabel(true)).toBe("Verbatim quote matched");
    expect(evidenceLabel(false)).toBe("No verbatim quote match");
    expect(evidenceLabel(undefined)).toBe("No verbatim quote match");
    expect(evidenceClass(true)).toContain("emerald");
    expect(evidenceClass(false)).toContain("amber");
  });

  it("reports partial and complete competency quote-match counts", () => {
    expect(quoteMatchLabel(0, 0)).toBe("No scored turns");
    expect(quoteMatchLabel(0, 2)).toBe("No quote match (0/2)");
    expect(quoteMatchLabel(1, 2)).toBe("Partial quote match (1/2)");
    expect(quoteMatchLabel(2, 2)).toBe("Quote matched (2/2)");
  });
});
