import { describe, expect, it } from "vitest";

import type { InterviewReport } from "@/lib/api";
import { getCompletionPresentation } from "@/lib/interview-completion";

function report(overrides: Partial<InterviewReport> = {}): InterviewReport {
  return {
    session_id: "INT-123",
    job_title: "Backend Engineer",
    seniority: "mid",
    total_turns: 8,
    competencies: [],
    overall_score: 4.2,
    summary: "Assessment summary.",
    recommendation: "hire",
    strengths: [],
    gaps: [],
    competency_count: 4,
    assessed_count: 4,
    skipped_competencies: [],
    no_usable_answer_competencies: [],
    not_assessed: [],
    ended_early: false,
    evidence: [],
    model: "test-model",
    ...overrides,
  };
}

describe("getCompletionPresentation", () => {
  it("does not claim coverage while the report is loading", () => {
    const presentation = getCompletionPresentation({
      report: null,
      reportError: null,
      endedEarly: false,
    });

    expect(presentation.tone).toBe("slate");
    expect(presentation.description).toContain("report is being prepared");
    expect(presentation.description).not.toContain("All competencies");
  });

  it("explains report loading failures and supports retry in the view", () => {
    const presentation = getCompletionPresentation({
      report: null,
      reportError: "Unable to load report",
      endedEarly: false,
    });

    expect(presentation.tone).toBe("red");
    expect(presentation.description).toContain("couldn't be loaded");
    expect(presentation.description).toContain("Retry");
  });

  it("shows an insufficient-evidence state for a scoreless report", () => {
    const presentation = getCompletionPresentation({
      report: report({
        overall_score: null,
        recommendation: "inconclusive",
        summary: "No assessable answers were given.",
        assessed_count: 0,
      }),
      reportError: null,
      endedEarly: false,
    });

    expect(presentation.eyebrow).toBe("Inconclusive");
    expect(presentation.heading).toBe("Insufficient evidence");
    expect(presentation.tone).toBe("slate");
    expect(presentation.description).toContain(
      "No assessable answers were given.",
    );
    expect(presentation.description).toContain("0 of 4");
  });

  it("states the exact cause of an early end when the report names one", () => {
    const reason =
      "The interview ended early after 4 turns: 3 consecutive replies contained no usable text.";

    const presentation = getCompletionPresentation({
      report: report({
        overall_score: null,
        recommendation: "inconclusive",
        ended_early: true,
        ended_early_reason: reason,
        summary: "No assessable answers were given.",
        assessed_count: 0,
      }),
      reportError: null,
      endedEarly: true,
    });

    expect(presentation.eyebrow).toBe("Ended early");
    expect(presentation.description).toContain(reason);
    expect(presentation.description).toContain("0 of 4");
  });

  it("distinguishes partial coverage from a complete assessment", () => {
    const presentation = getCompletionPresentation({
      report: report({
        assessed_count: 3,
        not_assessed: ["Communication"],
      }),
      reportError: null,
      endedEarly: false,
    });

    expect(presentation.eyebrow).toBe("Partial coverage");
    expect(presentation.tone).toBe("amber");
    expect(presentation.description).toContain("3 of 4");
  });

  it("uses an amber state for early completion", () => {
    const presentation = getCompletionPresentation({
      report: report({
        overall_score: null,
        recommendation: "inconclusive",
        summary: "No assessable answers were given.",
        assessed_count: 0,
      }),
      reportError: null,
      endedEarly: true,
    });

    expect(presentation.eyebrow).toBe("Ended early");
    expect(presentation.tone).toBe("amber");
  });
});
