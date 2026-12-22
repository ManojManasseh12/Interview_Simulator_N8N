import Link from "next/link";

import type { SessionSummary } from "@/lib/api";
import { StatusBadge } from "@/components/ui";
import { SessionCandidateCell } from "./SessionCandidateCell";
import {
  SessionRecommendationCell,
  SessionScoreCell,
} from "./SessionEvaluationCells";
import { SessionRowActions } from "./SessionRowActions";
import { SessionTurnsCell } from "./SessionTurnsCell";

export function SessionTableRow({
  session,
  onDelete,
}: {
  session: SessionSummary;
  onDelete: (session: SessionSummary) => void;
}) {
  return (
    <tr className="transition-colors hover:bg-slate-50/60 dark:hover:bg-slate-900/40">
      <td className="whitespace-nowrap px-4 py-4 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
        <Link
          href={`/interviews/${encodeURIComponent(session.session_id)}`}
          className="hover:underline"
        >
          {session.session_id}
        </Link>
      </td>
      <td className="px-4 py-4">
        <Link
          href={`/interviews/${encodeURIComponent(session.session_id)}`}
          className="font-semibold text-slate-900 hover:text-indigo-700 dark:text-slate-100 dark:hover:text-indigo-300"
        >
          {session.job_title}
        </Link>
      </td>
      <td className="px-4 py-4">
        <SessionCandidateCell session={session} />
      </td>
      <td className="px-4 py-4">
        <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium capitalize text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {session.seniority}
        </span>
      </td>
      <td className="px-4 py-4">
        <StatusBadge status={session.status} />
      </td>
      <td className="px-4 py-4">
        <SessionTurnsCell session={session} />
      </td>
      <td className="px-4 py-4">
        <SessionScoreCell session={session} />
      </td>
      <td className="px-4 py-4">
        <SessionRecommendationCell session={session} />
      </td>
      <td className="whitespace-nowrap px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
        {session.updated_at
          ? new Date(session.updated_at).toLocaleString(undefined, {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })
          : "—"}
      </td>
      <td className="whitespace-nowrap px-4 py-4">
        <SessionRowActions session={session} onDelete={onDelete} />
      </td>
    </tr>
  );
}
