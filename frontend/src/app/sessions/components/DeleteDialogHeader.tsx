export function DeleteDialogHeader({
  sessionId,
  candidate,
}: {
  sessionId: string;
  candidate: string;
}) {
  return (
    <div className="flex items-start gap-4">
      <span
        aria-hidden="true"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="h-5 w-5"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 8v4m0 4h.01M10.3 3.9 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3l-7.5-13.1a2 2 0 0 0-3.4 0Z"
          />
        </svg>
      </span>
      <div>
        <h2
          id="delete-session-title"
          className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white"
        >
          Delete session {sessionId}?
        </h2>
        <p
          id="delete-session-description"
          className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400"
        >
          This permanently removes {candidate}&apos;s interview session,
          transcript, and report. This can&apos;t be undone.
        </p>
      </div>
    </div>
  );
}
