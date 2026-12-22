import Link from "next/link";

export function InterviewFormActions({
  submitting,
  onFillExample,
}: {
  submitting: boolean;
  onFillExample: () => void;
}) {
  return (
    <>
      <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-6 dark:border-slate-800">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
        >
          {submitting ? "Preparing your interview…" : "Create interview"}
        </button>
        <button
          type="button"
          onClick={onFillExample}
          disabled={submitting}
          className="rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Fill with example
        </button>
        <Link
          href="/sessions"
          className="rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
        >
          Cancel
        </Link>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        {submitting
          ? "The model is reading the brief and drafting the first question."
          : "Usually takes a few seconds."}
      </p>
    </>
  );
}
