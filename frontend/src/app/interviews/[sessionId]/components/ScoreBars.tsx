"use client";

import type { InterviewReport, ScoringAnchors } from "@/lib/api";
import {
  barClass,
  evidenceClass,
  evidenceLabel,
  formatScore,
  hasScoringAnchors,
  quoteMatchLabel,
  tickClass,
} from "@/lib/report";

function AnchorDetails({ anchors }: { anchors?: ScoringAnchors }) {
  if (!hasScoringAnchors(anchors)) return null;
  const rows = [
    ["1", anchors.score_1],
    ["3", anchors.score_3],
    ["5", anchors.score_5],
  ] as const;
  return (
    <details className="mt-2 text-xs text-slate-500 dark:text-slate-400">
      <summary className="cursor-pointer font-medium text-slate-600 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200">
        Scoring anchors (1 / 3 / 5)
      </summary>
      <dl className="mt-1.5 space-y-1.5">
        {rows.map(([score, text]) => (
          <div key={score} className="flex gap-2">
            <dt className="w-4 shrink-0 font-semibold text-slate-700 dark:text-slate-300">
              {score}
            </dt>
            <dd>{text || "—"}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function EvidenceBlock({
  quote,
}: {
  quote: InterviewReport["evidence"][number] | undefined;
}) {
  if (!quote) return null;
  const verified = quote.evidence_verified === true;
  return (
    <div className="mt-2">
      <blockquote className="border-l-2 border-indigo-200 pl-3 text-xs leading-5 text-slate-500 dark:border-indigo-900 dark:text-slate-400">
        “{quote.quote}”
        <span className="ml-1 text-slate-400">
          — turn {quote.turn_number}
        </span>
      </blockquote>
      <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-3">
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${evidenceClass(
            verified,
          )}`}
        >
          {evidenceLabel(verified)}
        </span>
        {!verified && (
          <span className="text-[11px] text-amber-700 dark:text-amber-400">
            No verbatim quote match in the answer
          </span>
        )}
      </div>
      {quote.rationale && (
        <p className="mt-1.5 pl-3 text-xs leading-5 text-slate-600 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            Rationale:{" "}
          </span>
          {quote.rationale}
        </p>
      )}
    </div>
  );
}

function CompetencyScoreBar({
  score,
  quote,
}: {
  score: InterviewReport["competencies"][number];
  quote: InterviewReport["evidence"][number] | undefined;
}) {
  const verifiedTurns = score.verified_turns ?? 0;
  const quoteIncomplete = verifiedTurns < score.turns;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-slate-800 dark:text-slate-200">
          {score.competency}
          <span className="ml-2 text-xs font-normal text-slate-500">
            weight {score.weight}
          </span>
        </span>
        <span className="flex items-center gap-2">
          {quoteIncomplete && (
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${evidenceClass(
                false,
              )}`}
            >
              {quoteMatchLabel(verifiedTurns, score.turns)}
            </span>
          )}
          <span className={`text-xs font-semibold ${tickClass(score.average)}`}>
            {formatScore(score.average)}/5 · {score.turns} turn
            {score.turns === 1 ? "" : "s"}
          </span>
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div
          className={`h-2 rounded-full ${barClass(score.average)}`}
          style={{ width: `${(score.average / 5) * 100}%` }}
        />
      </div>
      <div
        aria-hidden="true"
        className="mt-1 flex justify-between px-0.5 text-[10px] font-semibold"
      >
        {[1, 2, 3, 4, 5].map((tick) => (
          <span
            key={tick}
            className={`${tickClass(tick)} ${
              tick <= score.average ? "" : "opacity-25"
            }`}
          >
            {tick}
          </span>
        ))}
      </div>
      <AnchorDetails anchors={score.anchors} />
      <EvidenceBlock quote={quote} />
    </div>
  );
}

function UnassessedScoreRow({ name, label }: { name: string; label: string }) {
  return (
    <div className="text-slate-500 dark:text-slate-400">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium">{name}</span>
        <span className="text-xs">{label}</span>
      </div>
      <div className="mt-1.5 h-2 rounded-full border border-dashed border-slate-300 dark:border-slate-700" />
    </div>
  );
}

export function ScoreBars({ report }: { report: InterviewReport }) {
  const evidence = new Map(
    report.evidence.map((item) => [item.competency, item]),
  );

  return (
    <div className="mt-5 space-y-4">
      {report.competencies.map((score) => (
        <CompetencyScoreBar
          key={score.competency}
          score={score}
          quote={evidence.get(score.competency)}
        />
      ))}
      {report.not_assessed.map((name) => (
        <UnassessedScoreRow key={name} name={name} label="Not assessed" />
      ))}
      {report.skipped_competencies.map((name) => (
        <UnassessedScoreRow key={name} name={name} label="Skipped" />
      ))}
      {report.no_usable_answer_competencies.map((name) => (
        <UnassessedScoreRow key={name} name={name} label="No usable answer" />
      ))}
    </div>
  );
}
