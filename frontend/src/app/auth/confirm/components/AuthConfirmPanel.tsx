import Link from "next/link";

export function AuthConfirmPanel({
  status,
  error,
}: {
  status: string;
  error: string | null;
}) {
  if (error) {
    return (
      <div className="mt-6">
        <div
          role="alert"
          className="rounded-xl bg-amber-50 px-4 py-3.5 dark:bg-amber-950/40"
        >
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
            Link expired or already used?
          </p>
          <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">
            {error} Return to sign-in to request a fresh link.
          </p>
        </div>
        <Link
          href="/"
          className="mt-4 block rounded-lg border border-slate-200 bg-white py-2.5 text-center text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Back to Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-6 rounded-xl bg-indigo-50 px-5 py-5 dark:bg-indigo-950/40">
      <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-300">
        <span className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-300 border-t-indigo-600 dark:border-indigo-800 dark:border-t-indigo-300" />
        Verifying link
      </p>
      <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
        Authenticating magic link…
      </h2>
      <p className="mt-1.5 text-sm leading-6 text-slate-600 dark:text-slate-300">
        We&apos;re verifying your invitation. You&apos;ll be taken to your
        interview when verification is complete.
      </p>
      <p className="sr-only" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
