import Link from "next/link";

import { RefreshIcon } from "./SessionIcons";

export function SessionsHeader({ onRefresh }: { onRefresh: () => void }) {
  return (
    <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1
          tabIndex={-1}
          className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white"
        >
          Interview Sessions
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          Track invitations, live interviews, and completed scorecards.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
        >
          <RefreshIcon />
          Refresh
        </button>
        <Link
          href="/interviews/new"
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
        >
          <span aria-hidden="true" className="text-base leading-none">
            +
          </span>
          New Interview
        </Link>
      </div>
    </div>
  );
}
