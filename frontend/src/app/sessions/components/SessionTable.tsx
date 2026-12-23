import type { SessionSummary } from "@/lib/api";
import { SessionTableRow } from "./SessionTableRow";

const HEADINGS = [
  "Session ID",
  "Role title",
  "Candidate",
  "Seniority",
  "Status",
  "Turns",
  "Score",
  "Recommendation",
  "Last updated",
  "Actions",
];

export function SessionTable({
  sessions,
  onDelete,
}: {
  sessions: SessionSummary[];
  onDelete: (session: SessionSummary) => void;
}) {
  return (
    <div className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
              {HEADINGS.map((heading) => (
                <th key={heading} className="px-4 py-3 font-semibold">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {sessions.map((session) => (
              <SessionTableRow
                key={session.session_id}
                session={session}
                onDelete={onDelete}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span>
          Showing {sessions.length} session{sessions.length === 1 ? "" : "s"}
        </span>
        <span>Last refreshed just now</span>
      </div>
    </div>
  );
}
