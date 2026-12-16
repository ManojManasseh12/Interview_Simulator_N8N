"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { api, type SessionSummary } from "@/lib/api";
import { ConfirmDeleteDialog } from "@/components/ConfirmDeleteDialog";
import {
  candidateLabel,
  formatScore,
  recommendationClass,
  recommendationLabel,
  scoreClass,
  turnsLabel,
} from "@/lib/report";
import { useAuth } from "@/components/auth-provider";
import { Breadcrumb, Eyebrow, StatusBadge } from "@/components/ui";
import { getAccessToken } from "@/lib/supabase";

const PAGE_SIZE = 20;

const FILTERS = [
  { value: "", label: "All" },
  { value: "invited", label: "Invited" },
  { value: "in_progress", label: "In Progress" },
  { value: "complete", label: "Complete" },
  { value: "ended_early", label: "Ended Early" },
];

export default function SessionsPage() {
  const { role, sessionId } = useAuth();
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SessionSummary | null>(
    null,
  );
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Debounce typing so each keystroke does not hit the API.
  useEffect(() => {
    const timer = setTimeout(() => setActiveQuery(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (role === "candidate") {
        setSessions([]);
        setHasMore(false);
        return;
      }
      setSessions(null);
      setError(null);
      setMoreError(null);
      try {
        const token = await getAccessToken();
        const data = await api.listSessions(token, {
          q: activeQuery || undefined,
          status: statusFilter || undefined,
          limit: PAGE_SIZE + 1,
          offset: 0,
        });
        if (!cancelled) {
          setSessions(data.slice(0, PAGE_SIZE));
          setHasMore(data.length > PAGE_SIZE);
        }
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
  }, [reloadKey, role, activeQuery, statusFilter]);

  const refresh = useCallback(() => {
    setSessions(null);
    setDeleteError(null);
    setMoreError(null);
    setPendingDelete(null);
    setReloadKey((key) => key + 1);
  }, []);

  async function handleLoadMore() {
    if (!sessions || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const token = await getAccessToken();
      const data = await api.listSessions(token, {
        q: activeQuery || undefined,
        status: statusFilter || undefined,
        limit: PAGE_SIZE + 1,
        offset: sessions.length,
      });
      const page = data.slice(0, PAGE_SIZE);
      setSessions((current) => (current ? [...current, ...page] : page));
      setHasMore(data.length > PAGE_SIZE);
    } catch (err) {
      setMoreError(
        err instanceof Error ? err.message : "Could not load more sessions.",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setDeletingId(target.session_id);
    setDeleteError(null);
    try {
      const token = await getAccessToken();
      await api.deleteSession(target.session_id, token);
      setSessions((current) =>
        current
          ? current.filter((item) => item.session_id !== target.session_id)
          : current,
      );
      setPendingDelete(null);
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

  const filtered = Boolean(activeQuery || statusFilter);

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8">
      <Breadcrumb items={["Hiring workspace", "Sessions"]} />

      <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1
            tabIndex={-1}
            className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white"
          >
            Interview Sessions
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            Track invitations, live interviews, and completed scorecards.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refresh}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
          >
            <RefreshIcon />
            Refresh
          </button>
          <Link
            href="/interviews/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
          >
            <span aria-hidden="true" className="text-base leading-none">
              +
            </span>
            New Interview
          </Link>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-400">
            <SearchIcon />
          </span>
          <label htmlFor="session-search" className="sr-only">
            Search sessions
          </label>
          <input
            id="session-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by candidate, role, or session ID"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-indigo-950"
          />
        </div>
        <div
          role="group"
          aria-label="Filter by status"
          className="flex flex-wrap gap-2"
        >
          {FILTERS.map((filter) => {
            const active = statusFilter === filter.value;
            return (
              <button
                key={filter.value || "all"}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(filter.value)}
                className={`rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors ${
                  active
                    ? "border-indigo-100 bg-indigo-50 text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-300"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
                }`}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <p className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          Could not load sessions: {error}
        </p>
      )}

      {!error && sessions === null && (
        <p className="mt-8 text-sm text-slate-500">Loading sessions…</p>
      )}

      {!error && sessions?.length === 0 && (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-950">
          <Eyebrow>Session tracker</Eyebrow>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {filtered ? "No matching interviews" : "No interviews yet"}
          </h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            {filtered
              ? "Try a different search term or status."
              : "Create an interview brief to invite your first candidate."}
          </p>
          {filtered ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setStatusFilter("");
              }}
              className="mt-5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              Clear filters
            </button>
          ) : (
            <Link
              href="/interviews/new"
              className="mt-5 inline-block rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
            >
              + New Interview
            </Link>
          )}
        </div>
      )}

      {sessions && sessions.length > 0 && (
        <div className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                  {[
                    "Session ID",
                    "Role title",
                    "Candidate",
                    "Seniority",
                    "Status",
                    "Turns",
                    "Score",
                    "Recommendation",
                    "Last updated",
                    "Actions",
                  ].map((heading) => (
                    <th key={heading} className="px-4 py-3 font-semibold">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {sessions.map((session) => (
                  <tr
                    key={session.session_id}
                    className="transition-colors hover:bg-slate-50/60 dark:hover:bg-slate-900/40"
                  >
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
                      {session.candidate_name || session.candidate_email ? (
                        <>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {session.candidate_name || session.candidate_email}
                          </p>
                          {session.candidate_name && session.candidate_email && (
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              {session.candidate_email}
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="text-xs italic text-slate-500 dark:text-slate-400">
                          {candidateLabel()}
                        </span>
                      )}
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
                      {session.turns > 0 ? (
                        <div className="min-w-[92px]">
                          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            {turnsLabel(session.turns, session.max_turns)}
                          </p>
                          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              aria-hidden="true"
                              className="h-1.5 rounded-full bg-indigo-500"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round(
                                    (session.turns /
                                      Math.max(1, session.max_turns ?? 10)) *
                                      100,
                                  ),
                                )}%`,
                              }}
                            />
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          Not started
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      {session.score !== null && session.score !== undefined ? (
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${scoreClass(session.score)}`}
                        >
                          {formatScore(session.score)}
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          Not scored
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      {session.recommendation ? (
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${recommendationClass(session.recommendation)}`}
                        >
                          {recommendationLabel(session.recommendation)}
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          —
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
                      {session.updated_at
                        ? new Date(session.updated_at).toLocaleString(
                            undefined,
                            {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            },
                          )
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/interviews/${encodeURIComponent(session.session_id)}`}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          View
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingDelete(session);
                            setDeleteError(null);
                          }}
                          className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:border-red-300 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-300 dark:hover:bg-red-950/40"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>
              Showing {sessions.length} session{sessions.length === 1 ? "" : "s"}
            </span>
            <span>Last refreshed just now</span>
          </div>
        </div>
      )}

      {pendingDelete && (
        <ConfirmDeleteDialog
          sessionId={pendingDelete.session_id}
          candidate={
            pendingDelete.candidate_name ||
            pendingDelete.candidate_email ||
            "this candidate"
          }
          deleting={deletingId === pendingDelete.session_id}
          error={deleteError}
          onCancel={() => {
            setPendingDelete(null);
            setDeleteError(null);
          }}
          onConfirm={() => void handleConfirmDelete()}
        />
      )}

      {moreError && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          Could not load more sessions: {moreError}
        </p>
      )}

      {sessions && sessions.length > 0 && hasMore && (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => void handleLoadMore()}
            disabled={loadingMore}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
          >
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </main>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <circle cx="8.5" cy="8.5" r="5.5" />
      <path d="m13 13 3.5 3.5" strokeLinecap="round" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16.5 8A6.5 6.5 0 1 0 17 12" />
      <path d="M17 4v4h-4" />
    </svg>
  );
}
