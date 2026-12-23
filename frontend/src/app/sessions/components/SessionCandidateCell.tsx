import type { SessionSummary } from "@/lib/api";
import { candidateLabel } from "@/lib/report";

export function SessionCandidateCell({ session }: { session: SessionSummary }) {
  if (!session.candidate_name && !session.candidate_email) {
    return (
      <span className="text-xs italic text-slate-500 dark:text-slate-400">
        {candidateLabel()}
      </span>
    );
  }

  return (
    <>
      <p className="font-semibold text-slate-900 dark:text-slate-100">
        {session.candidate_name || session.candidate_email}
      </p>
      {session.candidate_name && session.candidate_email && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {session.candidate_email}
        </p>
      )}
    </>
  );
}
