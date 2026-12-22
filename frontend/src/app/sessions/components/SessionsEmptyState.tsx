import Link from "next/link";

import { Eyebrow } from "@/components/ui";

export function SessionsEmptyState({
  filtered,
  onClearFilters,
}: {
  filtered: boolean;
  onClearFilters: () => void;
}) {
  return (
    <div className="mt-6 rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-950">
      <Eyebrow>Session tracker</Eyebrow>
      <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
        {filtered ? "No matching interviews" : "No interviews yet"}
      </h2>
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
        {filtered
          ? "Try a different search term or status."
          : "Create an interview brief to invite your first candidate."}
      </p>
      {filtered ? (
        <button
          type="button"
          onClick={onClearFilters}
          className="mt-5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
        >
          Clear filters
        </button>
      ) : (
        <Link
          href="/interviews/new"
          className="mt-5 inline-block rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
        >
          + New Interview
        </Link>
      )}
    </div>
  );
}
