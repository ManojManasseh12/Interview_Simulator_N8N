import type { SessionSummary } from "@/lib/api";
import { turnsLabel } from "@/lib/report";

export function SessionTurnsCell({ session }: { session: SessionSummary }) {
  if (session.turns <= 0) {
    return (
      <span className="text-slate-500 dark:text-slate-400">Not started</span>
    );
  }

  return (
    <div className="min-w-[92px]">
      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
        {turnsLabel(session.turns, session.max_turns)}
      </p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div
          aria-hidden="true"
          className="h-1.5 rounded-full bg-indigo-500"
          style={{
            width: `${Math.min(
              100,
              Math.round(
                (session.turns / Math.max(1, session.max_turns ?? 10)) * 100,
              ),
            )}%`,
          }}
        />
      </div>
    </div>
  );
}
