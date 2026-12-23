"use client";

import { type TurnLog, isEvidence } from "@/lib/api";
import { scoreClass } from "@/lib/report";
import { SoftBadge } from "@/components/ui";
import { DECISION_CLASSES, DECISION_LABELS } from "../utils/turn-display";
import { TurnScoreEvidence } from "./TurnScoreEvidence";

export function TurnHistory({
  turn,
  showScores,
}: {
  turn: TurnLog;
  showScores: boolean;
}) {
  const questionSnippet =
    turn.question.length > 90
      ? `${turn.question.slice(0, 90).trimEnd()}…`
      : turn.question;
  const answerSnippet =
    turn.answer.length > 90 ? `${turn.answer.slice(0, 90).trimEnd()}…` : turn.answer;

  return (
    <details className="group rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm">
        <span className="font-mono text-xs text-slate-400">
          #{turn.turn_number}
        </span>
        <span className="font-semibold text-slate-800 dark:text-slate-200">
          {turn.competency}
        </span>
        {showScores && isEvidence(turn) && turn.score !== undefined && turn.decision && (
          <>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${scoreClass(turn.score)}`}
            >
              {turn.score}/5
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${DECISION_CLASSES[turn.decision]}`}
            >
              {DECISION_LABELS[turn.decision]}
            </span>
          </>
        )}
        {turn.skipped && <SoftBadge tone="slate">Skipped</SoftBadge>}
        {turn.no_answer && !turn.skipped && (
          <SoftBadge tone="slate">No usable answer</SoftBadge>
        )}
        <span className="ml-auto text-xs text-slate-400 group-open:hidden">
          Show
        </span>
        <span className="ml-auto hidden text-xs text-slate-400 group-open:inline">
          Hide
        </span>
        <span className="basis-full truncate pl-7 text-xs text-slate-500">
          Q: {questionSnippet} · A: {answerSnippet}
        </span>
      </summary>
      <div className="space-y-3 border-t border-slate-200 px-4 py-4 text-sm dark:border-slate-800">
        <div>
          <h4 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            Question
          </h4>
          <p className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
            {turn.question}
          </p>
        </div>
        <div>
          <h4 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            Answer
          </h4>
          <p className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
            {turn.answer}
          </p>
        </div>
        {showScores && isEvidence(turn) && (
          <div className="grid gap-3 sm:grid-cols-2">
            <p className="text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                Strengths:{" "}
              </span>
              {turn.strengths || "—"}
            </p>
            <p className="text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                Gaps:{" "}
              </span>
              {turn.gaps || "—"}
            </p>
          </div>
        )}
        {showScores && isEvidence(turn) && <TurnScoreEvidence turn={turn} />}
      </div>
    </details>
  );
}
