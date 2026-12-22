import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { InterviewReport, TurnLog } from "@/lib/api";
import { ReportDetails } from "./ReportDetails";
import { TurnFeedback } from "./TurnFeedback";
import { TurnHistory } from "./TurnHistory";
import { TurnScoreEvidence } from "./TurnScoreEvidence";

afterEach(cleanup);

function report(): InterviewReport {
  return {
    session_id: "INT-SCORING",
    job_title: "Backend Engineer",
    seniority: "mid",
    total_turns: 2,
    competencies: [
      {
        competency: "API design",
        average: 4,
        turns: 1,
        weight: 3,
        anchors: {
          score_1: "No API contract.",
          score_3: "Basic API design.",
          score_5: "Designs failure handling and trade-offs.",
        },
        verified_turns: 1,
        low_confidence: false,
      },
      {
        competency: "Databases",
        average: 2,
        turns: 1,
        weight: 2,
        anchors: {
          score_1: "No database fundamentals.",
          score_3: "Basic schema design.",
          score_5: "Scales schemas with replication trade-offs.",
        },
        verified_turns: 0,
        low_confidence: true,
      },
    ],
    overall_score: 3.2,
    summary: "Mixed evidence.",
    recommendation: "maybe",
    strengths: ["API design — turn 1: token bucket design."],
    gaps: ["Databases — turn 2: limited depth."],
    competency_count: 2,
    assessed_count: 2,
    skipped_competencies: [],
    no_usable_answer_competencies: [],
    not_assessed: [],
    ended_early: false,
    evidence: [
      {
        competency: "API design",
        turn_number: 1,
        score: 4,
        quote: "Use a token bucket in Redis.",
        rationale: "Concrete rate-limiter design.",
        evidence_verified: true,
        low_confidence: false,
      },
      {
        competency: "Databases",
        turn_number: 2,
        score: 2,
        quote: "I would use Postgres.",
        rationale: "Limited depth on indexes.",
        evidence_verified: false,
        low_confidence: true,
      },
    ],
    low_confidence_competencies: ["Databases"],
    verified_evidence_turns: 1,
    scored_turns: 2,
    notes: ["Limited evidence — turn 2: named an index."],
    critical_weaknesses: [
      "Databases — average 2.0/5 across 1 scored turn (role-critical weight 5/5; 0/1 verbatim quotes matched). Informational only; recommendation unchanged.",
    ],
    model: "test-model",
  };
}

function verifiedTurn(): TurnLog {
  return {
    turn_number: 1,
    competency: "API design",
    question: "How would you rate limit?",
    answer: "Use a token bucket in Redis.",
    score: 4,
    decision: "advance",
    no_answer: false,
    skipped: false,
    why_note: "Clean design.",
    evidence: "Use a token bucket in Redis.",
    rationale: "Concrete rate-limiter design.",
    evidence_verified: true,
    low_confidence: false,
  };
}

describe("ReportDetails scoring evidence", () => {
  it("shows quote-match coverage, warnings, anchors and quotes", () => {
    const { container } = render(
      <ReportDetails report={report()} downloading={false} onDownload={vi.fn()} />,
    );
    const text = container.textContent ?? "";

    expect(text).toContain("1 of 2 scored turns have a verbatim quote match");
    expect(text).toContain("Quote matching incomplete");
    expect(text).toContain("have no verbatim quote match for Databases");
    expect(text).toContain("not that the score is correct");
    expect(text).toContain("Role-critical competency watchlist");
    expect(text).toContain("Informational only");
    expect(text).toContain("Databases — average 2.0/5");
    expect(text).toContain("Additional notes");
    expect(text).toContain("Limited evidence — turn 2: named an index.");
    expect(text).toContain("Designs failure handling and trade-offs.");
    expect(text).toContain("Scales schemas with replication trade-offs.");
    expect(text).toContain("Use a token bucket in Redis.");
    expect(text).toContain("Rationale: Concrete rate-limiter design.");
    expect(text).toContain("No quote match (0/1)");
    expect(screen.getAllByText("No verbatim quote match").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Verbatim quote matched").length).toBeGreaterThan(0);
  });

  it("shows a partial quote-match badge instead of hiding unmatched turns", () => {
    const partial = report();
    partial.competencies = [
      {
        ...partial.competencies[0],
        turns: 2,
        verified_turns: 1,
        low_confidence: true,
      },
    ];
    const { container } = render(
      <ReportDetails report={partial} downloading={false} onDownload={vi.fn()} />,
    );
    expect(container.textContent).toContain("Partial quote match (1/2)");
  });
});

describe("TurnScoreEvidence", () => {
  it("renders matched rationale and quoted evidence for a reviewer", () => {
    render(<TurnScoreEvidence turn={verifiedTurn()} />);
    expect(screen.getByText("Verbatim quote matched")).toBeTruthy();
    expect(
      screen.getByText(/Concrete rate-limiter design/),
    ).toBeTruthy();
    expect(screen.getByText(/Use a token bucket in Redis/)).toBeTruthy();
    expect(
      screen.queryByText(/not found verbatim|No verbatim evidence quote/),
    ).toBeNull();
  });

  it("explains an unmatched quote without claiming the score is wrong", () => {
    const turn = {
      ...verifiedTurn(),
      evidence: "invented quote",
      evidence_verified: false,
      low_confidence: true,
    };
    render(<TurnScoreEvidence turn={turn} />);
    expect(screen.getByText("No verbatim quote match")).toBeTruthy();
    const text = screen.getByText(/was not found verbatim in the answer/);
    expect(text.textContent).toContain("score is unchanged");
  });

  it("explains when no evidence quote was returned", () => {
    const turn = {
      ...verifiedTurn(),
      evidence: "",
      rationale: "Vague answer.",
      evidence_verified: false,
      low_confidence: true,
    };
    render(<TurnScoreEvidence turn={turn} />);
    expect(
      screen.getByText(/No verbatim evidence quote was returned/),
    ).toBeTruthy();
  });

  it("is omitted for skipped or non-answer turns", () => {
    const turn = {
      ...verifiedTurn(),
      skipped: true,
      answer: "I don't know",
    };
    const { container } = render(<TurnScoreEvidence turn={turn} />);
    expect(container.textContent).toBe("");
  });

  it("is only rendered in reviewer views when scores are visible", () => {
    const turn = verifiedTurn();
    const candidateView = render(<TurnHistory turn={turn} showScores={false} />);
    expect(candidateView.container.textContent).not.toContain("Quoted evidence");
    cleanup();

    const reviewerView = render(<TurnHistory turn={turn} showScores />);
    expect(reviewerView.container.textContent).toContain("Quoted evidence");
    expect(reviewerView.container.textContent).toContain(
      "Concrete rate-limiter design.",
    );
    cleanup();

    const hiddenFeedback = render(
      <TurnFeedback turn={turn} showScores={false} />,
    );
    expect(hiddenFeedback.container.textContent).not.toContain("Score evidence");
    cleanup();

    const visibleFeedback = render(<TurnFeedback turn={turn} showScores />);
    expect(visibleFeedback.container.textContent).toContain("Score evidence");
  });
});
