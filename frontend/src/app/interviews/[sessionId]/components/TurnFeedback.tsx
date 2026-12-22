"use client";

import { type TurnLog, isEvidence } from "@/lib/api";
import { scoreClass } from "@/lib/report";
import { SoftBadge } from "@/components/ui";
import { DECISION_CLASSES, DECISION_LABELS } from "../utils/turn-display";
import { TurnScoreEvidence } from "./TurnScoreEvidence";

export function TurnFeedback({
  turn,
  showScores,
}: {
  turn: TurnLog;
  showScores: boolean;
}) {
  return (
    <section className="mt-4 rounded-2xl border border-slate-200 bg-sky-50/60 p-5 dark:border-slate-800 dark:bg-sky-950/20">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
          Feedback on your last answer
        </span>
        <SoftBadge tone="slate">{turn.competency}</SoftBadge>
        {turn.skipped && <SoftBadge tone="slate">Skipped</SoftBadge>}
        {turn.no_answer && !turn.skipped && (
          <SoftBadge tone="slate">No usable answer</SoftBadge>
        )}
        {showScores && isEvidence(turn) && turn.score !== undefined && turn.decision && (
          <>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${scoreClass(turn.score)}`}
            >
              Score {turn.score}/5
            </span>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${DECISION_CLASSES[turn.decision]}`}
            >
              {DECISION_LABELS[turn.decision]}
            </span>
            {turn.off_topic && (
              <span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 ring-1 ring-inset ring-red-600/10 dark:bg-red-950/40 dark:text-red-300">
                Off topic
              </span>
            )}
          </>
        )}
      </div>

      {!showScores && (
        <p className="mt-3 text-sm leading-6 text-slate-700 dark:text-slate-300">
          {turn.skipped
            ? "You skipped this question. The interviewer will move on to the next topic."
            : turn.no_answer
              ? "We didn't catch a usable answer, so the interviewer will move on."
              : "Answer recorded. The interviewer will use it to choose the next question."}
        </p>
      )}

      {showScores && isEvidence(turn) && turn.why_note && (
        <p className="mt-3 text-sm leading-6 text-slate-700 dark:text-slate-300">
          {turn.why_note}
        </p>
      )}

      {showScores && isEvidence(turn) && <TurnScoreEvidence turn={turn} />}

      {showScores && isEvidence(turn) && (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">
              Strengths
            </h3>
            <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">
              {turn.strengths || "—"}
            </p>
          </div>
          <div>
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-700 dark:text-amber-400">
              Gaps
            </h3>
            <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">
              {turn.gaps || "—"}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
