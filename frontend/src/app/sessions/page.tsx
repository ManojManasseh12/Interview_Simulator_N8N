"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { api, type SessionSummary } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { getAccessToken } from "@/lib/supabase";

export default function SessionsPage() {
  const { role, sessionId } = useAuth();
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (role === "candidate") {
        setSessions([]);
        return;
      }
      setError(null);
      try {
        const token = await getAccessToken();
        const data = await api.listSessions(token);
        if (!cancelled) setSessions(data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unknown error");
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [reloadKey, role]);

  const refresh = useCallback(() => {
    setSessions(null);
    setDeleteError(null);
    setReloadKey((key) => key + 1);
  }, []);

  async function handleDelete(session: SessionSummary) {
    const label = session.candidate_name || session.candidate_email || session.job_title;
    const confirmed = window.confirm(
      `Delete ${session.session_id}?\n\n${label}\n\nThis removes the transcript, report and checkpoints.`,
    );
    if (!confirmed) return;

    setDeletingId(session.session_id);
    setDeleteError(null);
    try {
      const token = await getAccessToken();
      await api.deleteSession(session.session_id, token);
      setSessions((current) =>
        current
          ? current.filter((item) => item.session_id !== session.session_id)
          : current,
      );
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Could not delete the session.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  if (role === "candidate") {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Your interview
        </h1>
        <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
          Interview invitations are managed by the hiring manager. You can only
          open the interview you were invited to.
        </p>
        {sessionId ? (
          <Link
            href={`/interviews/${encodeURIComponent(sessionId)}`}
            className="mt-6 inline-block rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            Open my interview
          </Link>
        ) : (
          <p className="mt-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
            No open invitation was found for this email. Ask the hiring manager
            to resend the invite.
          </p>
        )}
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Interview sessions
          </h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Most recent sessions stored by the backend.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/interviews/new"
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            New interview
          </Link>
          <button
            type="button"
            onClick={refresh}
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            Refresh
          </button>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            Back to overview
          </Link>
        </div>
      </div>

      {error && (
        <p className="mt-8 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          Could not load sessions: {error}
        </p>
      )}

      {deleteError && (
        <p
          role="alert"
          className="mt-8 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          Could not delete that session: {deleteError}
        </p>
      )}

      {!error && sessions === null && (
        <p className="mt-8 text-sm text-zinc-500">Loading sessions…</p>
      )}

      {!error && sessions?.length === 0 && (
        <div className="mt-8 rounded-xl border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-700">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            No sessions yet
          </p>
          <p className="mt-2 text-sm text-zinc-500">
            Fill in a role brief and the simulator will start the first
            question.
          </p>
          <Link
            href="/interviews/new"
            className="mt-4 inline-block rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            Create your first interview
          </Link>
        </div>
      )}

      {sessions && sessions.length > 0 && (
        <div className="mt-8 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
              <thead className="bg-zinc-50 dark:bg-zinc-900">
                <tr>
                  {[
                    "Session",
                    "Role",
                    "Candidate",
                    "Seniority",
                    "Status",
                    "Turns",
                    "Updated",
                    "Actions",
                  ].map((heading) => (
                    <th
                      key={heading}
                      className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 bg-white dark:divide-zinc-800 dark:bg-zinc-950">
                {sessions.map((session) => (
                  <tr key={session.session_id}>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">
                      <Link
                        href={`/interviews/${encodeURIComponent(session.session_id)}`}
                        className="text-zinc-900 underline decoration-zinc-300 underline-offset-4 transition-colors hover:decoration-zinc-500 dark:text-zinc-100 dark:decoration-zinc-700 dark:hover:decoration-zinc-400"
                      >
                        {session.session_id}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/interviews/${encodeURIComponent(session.session_id)}`}
                        className="text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100"
                      >
                        {session.job_title}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-zinc-700 dark:text-zinc-300">
                      {session.candidate_name || session.candidate_email ? (
                        <span>
                          {session.candidate_name}
                          {session.candidate_name && session.candidate_email
                            ? " · "
                            : ""}
                          {session.candidate_email}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 capitalize text-zinc-700 dark:text-zinc-300">
                      {session.seniority}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                        {session.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zinc-700 dark:text-zinc-300">
                      {session.turns}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-zinc-500">
                      {session.updated_at
                        ? new Date(session.updated_at).toLocaleString()
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDelete(session)}
                        disabled={deletingId === session.session_id}
                        aria-label={`Delete session ${session.session_id}`}
                        className="rounded-md border border-red-300 px-2.5 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/50"
                      >
                        {deletingId === session.session_id
                          ? "Deleting…"
                          : "Delete"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </main>
  );
}
