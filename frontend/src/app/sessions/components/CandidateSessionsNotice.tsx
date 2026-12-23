import Link from "next/link";

import { Breadcrumb, Eyebrow } from "@/components/ui";

export function CandidateSessionsNotice({
  sessionId,
}: {
  sessionId: string | null;
}) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 pb-16 pt-8">
      <Breadcrumb items={["Candidate portal", "Your interview"]} />
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-950">
        <Eyebrow>Session</Eyebrow>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Your interview
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
          Interview invitations are managed by the hiring manager. You can
          only open the interview you were invited to.
        </p>
        {sessionId ? (
          <Link
            href={`/interviews/${encodeURIComponent(sessionId)}`}
            className="mt-6 inline-block rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
          >
            Open my interview
          </Link>
        ) : (
          <p className="mt-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            No open invitation was found for this email. Ask the hiring
            manager to resend the invite.
          </p>
        )}
      </div>
    </main>
  );
}
