import type { SessionSummary } from "@/lib/api";
import {
  formatScore,
  recommendationClass,
  recommendationLabel,
  scoreClass,
} from "@/lib/report";

export function SessionScoreCell({ session }: { session: SessionSummary }) {
  if (session.score === null || session.score === undefined) {
    return (
      <span className="text-slate-500 dark:text-slate-400">Not scored</span>
    );
  }

  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${scoreClass(session.score)}`}
    >
      {formatScore(session.score)}
    </span>
  );
}

export function SessionRecommendationCell({
  session,
}: {
  session: SessionSummary;
}) {
  if (!session.recommendation) {
    return (
      <span className="text-slate-500 dark:text-slate-400">—</span>
    );
  }

  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${recommendationClass(session.recommendation)}`}
    >
      {recommendationLabel(session.recommendation)}
    </span>
  );
}
