import Link from "next/link";

import { Breadcrumb, Eyebrow } from "@/components/ui";

export function CandidateNewInterviewNotice({
  sessionId,
}: {
  sessionId: string | null;
}) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      <Breadcrumb items={["Candidate portal", "Your interview"]} />
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-950">
        <Eyebrow>Session</Eyebrow>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Your interview
        </h1>
        {sessionId ? (
          <>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
              Opening the interview you were invited to…
            </p>
            <Link
              href={`/interviews/${encodeURIComponent(sessionId)}`}
              className="mt-6 inline-block rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
            >
              Open my interview
            </Link>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
              Only hiring managers can create interviews. You can open the
              interview you were invited to from your sessions page.
            </p>
            <Link
              href="/sessions"
              className="mt-6 inline-block rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
            >
              Go to my sessions
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
