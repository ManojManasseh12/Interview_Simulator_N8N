import Link from "next/link";

import type { InterviewSession } from "@/lib/api";
import { Breadcrumb, SoftBadge, StatusBadge } from "@/components/ui";

export function InterviewHeader({
  session,
  canManage,
}: {
  session: InterviewSession;
  canManage: boolean;
}) {
  return (
    <>
      <Breadcrumb
        items={
          canManage
            ? ["Hiring workspace", "Interview session"]
            : ["Candidate portal", "Your interview"]
        }
      />

      <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-400">
            {session.session.session_id}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {session.session.job_title}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <SoftBadge tone="slate">
              <span className="capitalize">{session.session.seniority}</span>
            </SoftBadge>
            <StatusBadge status={session.session.status} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <Link
              href="/sessions"
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              All sessions
            </Link>
          )}
        </div>
      </div>
    </>
  );
}
