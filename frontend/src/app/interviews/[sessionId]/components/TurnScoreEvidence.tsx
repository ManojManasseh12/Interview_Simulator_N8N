import { type TurnLog, isEvidence } from "@/lib/api";
import { evidenceClass, evidenceLabel } from "@/lib/report";

/**
 * Reviewer-only explanation of a turn score. Never rendered in the
 * candidate-safe view; the API also strips these fields for candidates.
 */
export function TurnScoreEvidence({ turn }: { turn: TurnLog }) {
  if (!isEvidence(turn)) return null;
  const evidence = turn.evidence?.trim() ?? "";
  const rationale = turn.rationale?.trim() ?? "";
  const verified = turn.evidence_verified === true;
  if (!evidence && !rationale && !turn.low_confidence) return null;

  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-white/70 p-3 text-xs leading-5 text-slate-600 dark:border-slate-700 dark:bg-slate-950/50 dark:text-slate-400">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Score evidence
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${evidenceClass(
            verified,
          )}`}
        >
          {evidenceLabel(verified)}
        </span>
      </div>
      {rationale && (
        <p className="mt-1.5">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            Rationale:{" "}
          </span>
          {rationale}
        </p>
      )}
      {evidence && (
        <p className="mt-1">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            Quoted evidence:{" "}
          </span>
          “{evidence}”
        </p>
      )}
      {!verified && (
        <p className="mt-1 text-amber-700 dark:text-amber-400">
          {evidence
            ? "This quote was not found verbatim in the answer. The score is unchanged; quote match is unconfirmed."
            : "No verbatim evidence quote was returned. The score is unchanged; quote match is unconfirmed."}
        </p>
      )}
    </div>
  );
}
