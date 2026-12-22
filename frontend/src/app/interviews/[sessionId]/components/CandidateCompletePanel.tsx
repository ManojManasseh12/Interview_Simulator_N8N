"use client";

import Link from "next/link";

export function CandidateCompletePanel({ endedEarly }: { endedEarly: boolean }) {
  const tone = endedEarly
    ? {
        container:
          "border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/40",
        icon: "bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300",
        heading: "text-amber-900 dark:text-amber-100",
        body: "text-amber-800 dark:text-amber-200",
      }
    : {
        container:
          "border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/40",
        icon:
          "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300",
        heading: "text-emerald-900 dark:text-emerald-100",
        body: "text-emerald-800 dark:text-emerald-200",
      };

  return (
    <section
      className={`mx-auto mt-8 max-w-3xl rounded-2xl border px-6 py-8 text-center ${tone.container}`}
    >
      <span className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full ${tone.icon}`}>
        <svg
          viewBox="0 0 20 20"
          className="h-6 w-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {endedEarly ? (
            <>
              <circle cx="10" cy="10" r="7.5" />
              <path d="M10 6v4m0 3h.01" />
            </>
          ) : (
            <path d="m4.5 10.5 3.5 3.5 7.5-8" />
          )}
        </svg>
      </span>
      <h2 className={`mt-4 text-xl font-semibold tracking-tight ${tone.heading}`}>
        {endedEarly ? "Interview ended early" : "Interview complete"}
      </h2>
      <p className={`mx-auto mt-2 max-w-lg text-sm leading-6 ${tone.body}`}>
        Thanks for your time. Your answers have been saved and the hiring team
        will review them. Scores and decisions are shown to the reviewer, not in
        candidate mode.
      </p>
      <Link
        href="/sessions"
        className="mt-6 inline-block rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
      >
        Back to sessions
      </Link>
    </section>
  );
}
