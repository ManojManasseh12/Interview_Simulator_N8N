export function AuthAlternativeMethods({
  busy,
  onGoogle,
  onMagicLink,
}: {
  busy: boolean;
  onGoogle: () => void;
  onMagicLink: () => void;
}) {
  return (
    <div className="mt-5">
      <div className="relative text-center">
        <span className="absolute inset-x-0 top-1/2 h-px bg-slate-200 dark:bg-slate-800" />
        <span className="relative bg-white px-2 text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:bg-slate-950">
          or
        </span>
      </div>
      <button
        type="button"
        onClick={onGoogle}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#EA4335"
            d="M12 5.04c1.62 0 3.06.56 4.2 1.64l3.12-3.12C17.46 1.8 14.96.75 12 .75 7.62.75 3.84 3.22 2.04 6.8l3.66 2.84C6.54 7.14 9.03 5.04 12 5.04z"
          />
          <path
            fill="#4285F4"
            d="M23.25 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.3c-.27 1.48-1.11 2.73-2.36 3.57l3.62 2.81c2.12-1.96 3.69-4.85 3.69-8.62z"
          />
          <path
            fill="#FBBC05"
            d="M5.7 14.36a7.2 7.2 0 0 1 0-4.72L2.04 6.8a11.26 11.26 0 0 0 0 10.4l3.66-2.84z"
          />
          <path
            fill="#34A853"
            d="M12 23.25c3.04 0 5.6-1 7.46-2.72l-3.62-2.81c-1 .68-2.29 1.08-3.84 1.08-2.97 0-5.46-2.1-6.3-4.9l-3.66 2.84c1.8 3.58 5.58 6.51 9.96 6.51z"
          />
        </svg>
        Continue with Google
      </button>

      <button
        type="button"
        onClick={onMagicLink}
        disabled={busy}
        className="mt-3 w-full rounded-lg border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        Email me a sign-in link
      </button>
    </div>
  );
}
