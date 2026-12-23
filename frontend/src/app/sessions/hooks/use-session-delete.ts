"use client";

import { useState } from "react";

import type { SessionSummary } from "@/lib/api";
import { deleteSessionById } from "../utils/session-queries";

export function useSessionDelete(
  onDeleted: (sessionId: string) => void,
) {
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SessionSummary | null>(
    null,
  );

  function requestDelete(session: SessionSummary) {
    setPendingDelete(session);
    setDeleteError(null);
  }

  function cancelDelete() {
    setPendingDelete(null);
    setDeleteError(null);
  }

  function resetDelete() {
    setPendingDelete(null);
    setDeleteError(null);
  }

  async function handleConfirmDelete() {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setDeletingId(target.session_id);
    setDeleteError(null);
    try {
      await deleteSessionById(target.session_id);
      onDeleted(target.session_id);
      setPendingDelete(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Could not delete the session.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return {
    deleteError,
    deletingId,
    pendingDelete,
    requestDelete,
    cancelDelete,
    resetDelete,
    handleConfirmDelete,
  };
}
