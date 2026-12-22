import type { InterviewReport } from "@/lib/api";
import { ReportBulletColumns } from "./ReportBulletColumns";
import { ScoreBars } from "./ScoreBars";

function coverageSummary(report: InterviewReport): string {
  let text = `${report.assessed_count} of ${report.competency_count} competencies assessed`;
  if (report.not_assessed.length > 0) {
    text += ` · not assessed: ${report.not_assessed.join(", ")}`;
  }
  if (report.skipped_competencies.length > 0) {
    text += ` · skipped: ${report.skipped_competencies.join(", ")}`;
  }
  if (report.no_usable_answer_competencies.length > 0) {
    text += ` · no usable answer: ${report.no_usable_answer_competencies.join(", ")}`;
  }
  if (report.scored_turns) {
    text += ` · ${
      report.verified_evidence_turns ?? 0
    } of ${report.scored_turns} scored turns have a verbatim quote match`;
  }
  if (report.model && report.overall_score !== null) {
    text += ` · scored with ${report.model}`;
  }
  return text;
}

export function ReportDetails({
  report,
  downloading,
  onDownload,
}: {
  report: InterviewReport;
  downloading: boolean;
  onDownload: () => void;
}) {
  return (
    <>
      <p className="mt-4 text-xs text-slate-500">{coverageSummary(report)}</p>

      {report.low_confidence_competencies &&
        report.low_confidence_competencies.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <p className="font-semibold">Quote matching incomplete</p>
            <p className="mt-0.5">
              One or more scored turns have no verbatim quote match for{" "}
              {report.low_confidence_competencies.join(", ")}. Scores remain
              included in the assessment; quote matching only confirms quoted
              text appears in the answer, not that the score is correct.
            </p>
          </div>
        )}

      {report.critical_weaknesses && report.critical_weaknesses.length > 0 && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <p className="font-semibold">
            Role-critical competency watchlist
          </p>
          <p className="mt-0.5">
            Informational only — this does not change the recommendation.
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            {report.critical_weaknesses.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      <ScoreBars report={report} />

      <p className="mt-6 text-sm leading-6 text-slate-700 dark:text-slate-300">
        {report.summary}
      </p>

      <ReportBulletColumns report={report} />

      <div className="mt-8 flex flex-wrap gap-3 border-t border-slate-200 pt-6 dark:border-slate-800">
        <button
          type="button"
          onClick={onDownload}
          disabled={downloading}
          className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 dark:disabled:bg-slate-800"
        >
          {downloading ? "Preparing PDF…" : "Download PDF report"}
        </button>
      </div>
    </>
  );
}
