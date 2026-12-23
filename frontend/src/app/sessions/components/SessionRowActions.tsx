import Link from "next/link";

import type { SessionSummary } from "@/lib/api";

export function SessionRowActions({
  session,
  onDelete,
}: {
  session: SessionSummary;
  onDelete: (session: SessionSummary) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Link
        href={`/interviews/${encodeURIComponent(session.session_id)}`}
        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        View
      </Link>
      <button
        type="button"
        onClick={() => onDelete(session)}
        className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:border-red-300 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-300 dark:hover:bg-red-950/40"
      >
        Delete
      </button>
    </div>
  );
}
