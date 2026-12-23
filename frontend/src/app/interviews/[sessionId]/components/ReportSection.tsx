"use client";

import { useState } from "react";

import type { InterviewReport, TurnLog } from "@/lib/api";
import {
  formatScore,
  recommendationClass,
  recommendationLabel,
} from "@/lib/report";
import { Eyebrow } from "@/components/ui";
import { ReportDetails } from "./ReportDetails";
import { ReportTranscript } from "./ReportTranscript";

function reportIsInconclusive(report: InterviewReport): boolean {
  return (
    report.overall_score === null || report.recommendation === "inconclusive"
  );
}

export function ReportSection({
  report,
  history,
  downloading,
  onDownload,
}: {
  report: InterviewReport;
  history: TurnLog[];
  downloading: boolean;
  onDownload: () => void;
}) {
  const [tab, setTab] = useState<"report" | "transcript">("report");
  const inconclusive = reportIsInconclusive(report);

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <Eyebrow>Overall score</Eyebrow>
            <p
              className={`mt-1 text-4xl font-semibold tracking-tight ${
                inconclusive
                  ? "text-slate-400 dark:text-slate-500"
                  : "text-slate-900 dark:text-white"
              }`}
            >
              {report.overall_score === null
                ? "—"
                : formatScore(report.overall_score)}
              {report.overall_score !== null && (
                <span
                  className={`ml-1 text-lg ${
                    inconclusive
                      ? "text-slate-300 dark:text-slate-600"
                      : "text-slate-400"
                  }`}
                >
                  / 5
                </span>
              )}
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${recommendationClass(
              report.recommendation,
            )}`}
          >
            {recommendationLabel(report.recommendation)}
          </span>
        </div>
        <div className="flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-900">
          {(["report", "transcript"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                tab === value
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "text-slate-600 hover:bg-white dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      {tab === "report" ? (
        <ReportDetails
          report={report}
          downloading={downloading}
          onDownload={onDownload}
        />
      ) : (
        <ReportTranscript history={history} />
      )}
    </section>
  );
}
