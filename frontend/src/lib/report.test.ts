import { describe, expect, it } from "vitest";

import {
  barClass,
  candidateLabel,
  formatScore,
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
