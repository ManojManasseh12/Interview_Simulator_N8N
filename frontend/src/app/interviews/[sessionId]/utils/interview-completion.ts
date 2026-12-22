import type { InterviewReport } from "@/lib/api";

export type CompletionTone = "amber" | "green" | "red" | "slate";

export interface CompletionPresentation {
  eyebrow: string;
  heading: string;
  description: string;
  tone: CompletionTone;
}

function withCoverage(report: InterviewReport, lead: string): string {
  const coverage = `Coverage: ${report.assessed_count} of ${report.competency_count} competencies assessed.`;
  return lead ? `${lead} ${coverage}` : coverage;
}

export function getCompletionPresentation({
  report,
  reportError,
  endedEarly,
}: {
  report: InterviewReport | null;
  reportError: string | null;
  endedEarly: boolean;
}): CompletionPresentation {
  if (!report) {
    return reportError
      ? {
          eyebrow: endedEarly ? "Ended early" : "Complete",
          heading: endedEarly ? "Interview ended early" : "Interview complete",
          description:
            "The report couldn't be loaded. Retry to view the assessment and coverage details.",
          tone: "red",
        }
      : {
          eyebrow: endedEarly ? "Ended early" : "Complete",
          heading: endedEarly ? "Interview ended early" : "Interview complete",
          description: "Your interview is complete. The report is being prepared.",
          tone: "slate",
        };
  }

  if (endedEarly) {
    return {
      eyebrow: "Ended early",
      heading: "Interview ended early",
      description: withCoverage(
        report,
        report.ended_early_reason || report.summary,
      ),
      tone: "amber",
    };
  }

  if (report.overall_score === null || report.recommendation === "inconclusive") {
    return {
      eyebrow: "Inconclusive",
      heading: "Insufficient evidence",
      description: withCoverage(
        report,
        report.ended_early_reason || report.summary,
      ),
      tone: "slate",
    };
  }

  if (
    report.not_assessed.length > 0 ||
    report.skipped_competencies.length > 0 ||
    report.no_usable_answer_competencies.length > 0
  ) {
    return {
      eyebrow: "Partial coverage",
      heading: "Interview complete",
      description: `${report.assessed_count} of ${report.competency_count} competencies were assessed. Skipped, unusable and uncovered areas are labelled below.`,
      tone: "amber",
    };
  }

  return {
    eyebrow: "Complete",
    heading: "Interview complete",
    description: "All competencies were assessed. Here is the scored report.",
    tone: "green",
  };
}
