"use client";

import type { InterviewReport, TurnLog } from "@/lib/api";
import { getCompletionPresentation } from "../utils/interview-completion";
import { CompletionStatusBanner } from "./CompletionStatusBanner";
import { ReportLoadingSkeleton } from "./ReportLoadingSkeleton";
import { ReportSection } from "./ReportSection";

export function CompletedPanel({
  report,
  reportError,
  downloading,
  status,
  history,
  onDownload,
  onRetry,
}: {
  report: InterviewReport | null;
  reportError: string | null;
  downloading: boolean;
  status: string;
  history: TurnLog[];
  onDownload: () => void;
  onRetry: () => void;
}) {
  const endedEarly = status === "ended_early";
  const presentation = getCompletionPresentation({
    report,
    reportError,
    endedEarly,
  });

  return (
    <>
      <CompletionStatusBanner presentation={presentation} />

      {reportError && (
        <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          <p>{reportError}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900"
          >
            Retry
          </button>
        </div>
      )}

      {!report && !reportError && <ReportLoadingSkeleton />}

      {report && (
        <ReportSection
          report={report}
          history={history}
          downloading={downloading}
          onDownload={onDownload}
        />
      )}
    </>
  );
}
