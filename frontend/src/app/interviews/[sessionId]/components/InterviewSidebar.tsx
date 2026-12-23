import { type InterviewSession, type TurnLog, isEvidence } from "@/lib/api";
import { scoreClass } from "@/lib/report";
import { Eyebrow } from "@/components/ui";

export function InterviewSidebar({
  session,
  canSeeScores,
}: {
  session: InterviewSession;
  canSeeScores: boolean;
}) {
  return (
    <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950">
        <Eyebrow>Competency checklist</Eyebrow>
        <ul className="mt-3 space-y-3">
          {session.session.competencies.map((competency) => {
            const turns = session.history.filter(
              (entry) => entry.competency === competency.name,
            );
            const evidenceTurns = turns.filter(
              (entry): entry is TurnLog & { score: number } =>
                isEvidence(entry) && entry.score !== undefined,
            );
            const average =
              evidenceTurns.length > 0
                ? evidenceTurns.reduce((sum, entry) => sum + entry.score, 0) /
                  evidenceTurns.length
                : null;
            return (
              <li key={competency.name}>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span
                    className={
                      turns.length > 0
                        ? "font-semibold text-slate-800 dark:text-slate-200"
                        : "text-slate-500 dark:text-slate-400"
                    }
                  >
                    {competency.name}
                  </span>
                  {canSeeScores && average !== null ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${scoreClass(average)}`}
                    >
                      {average.toFixed(1)}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">
                      {turns.length > 0 ? "✓" : "—"}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  weight {competency.weight} · {turns.length} turn
                  {turns.length === 1 ? "" : "s"}
                </p>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 text-xs leading-5 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
        <Eyebrow>How scoring works</Eyebrow>
        <p className="mt-2">
          Answers are scored 1–5. Strong answers advance to a new competency,
          weak answers get one focused follow-up, and the interviewer covers
          every competency before finishing.
        </p>
      </section>
    </aside>
  );
}
