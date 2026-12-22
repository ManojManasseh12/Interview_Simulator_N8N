"use client";

import { useAuth } from "@/components/auth-provider";
import { Breadcrumb } from "@/components/ui";
import { CandidateSessionsNotice } from "./components/CandidateSessionsNotice";
import { ConfirmDeleteDialog } from "./components/ConfirmDeleteDialog";
import { SessionTable } from "./components/SessionTable";
import { SessionsEmptyState } from "./components/SessionsEmptyState";
import { SessionsHeader } from "./components/SessionsHeader";
import { SessionsPagination } from "./components/SessionsPagination";
import { SessionsToolbar } from "./components/SessionsToolbar";
import { useSessionDelete } from "./hooks/use-session-delete";
import { useSessionList } from "./hooks/use-session-list";

export default function SessionsPage() {
  const { role, sessionId } = useAuth();
  const list = useSessionList(role);
  const deletion = useSessionDelete(list.removeSession);

  function handleRefresh() {
    list.refresh();
    deletion.resetDelete();
  }

  function handleClearFilters() {
    list.setQuery("");
    list.setStatusFilter("");
  }

  if (role === "candidate") {
    return <CandidateSessionsNotice sessionId={sessionId} />;
  }

  const filtered = Boolean(list.activeQuery || list.statusFilter);
  const { sessions } = list;
  const { pendingDelete } = deletion;

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8">
      <Breadcrumb items={["Hiring workspace", "Sessions"]} />

      <SessionsHeader onRefresh={handleRefresh} />

      <SessionsToolbar
        query={list.query}
        setQuery={list.setQuery}
        statusFilter={list.statusFilter}
        setStatusFilter={list.setStatusFilter}
      />

      {list.error && (
        <p className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          Could not load sessions: {list.error}
        </p>
      )}

      {!list.error && sessions === null && (
        <p className="mt-8 text-sm text-slate-500">Loading sessions…</p>
      )}

      {!list.error && sessions?.length === 0 && (
        <SessionsEmptyState
          filtered={filtered}
          onClearFilters={handleClearFilters}
        />
      )}

      {sessions && sessions.length > 0 && (
        <SessionTable sessions={sessions} onDelete={deletion.requestDelete} />
      )}

      {pendingDelete && (
        <ConfirmDeleteDialog
          sessionId={pendingDelete.session_id}
          candidate={
            pendingDelete.candidate_name ||
            pendingDelete.candidate_email ||
            "this candidate"
          }
          deleting={deletion.deletingId === pendingDelete.session_id}
          error={deletion.deleteError}
          onCancel={deletion.cancelDelete}
          onConfirm={() => void deletion.handleConfirmDelete()}
        />
      )}

      <SessionsPagination
        moreError={list.moreError}
        showLoadMore={Boolean(sessions && sessions.length > 0 && list.hasMore)}
        loadingMore={list.loadingMore}
        onLoadMore={() => void list.handleLoadMore()}
      />
    </main>
  );
}
