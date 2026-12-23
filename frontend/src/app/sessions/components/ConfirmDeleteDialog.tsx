"use client";

import { ConfirmDeleteActions } from "./ConfirmDeleteActions";
import { DeleteDialogHeader } from "./DeleteDialogHeader";
import { useConfirmDeleteDialog } from "../hooks/use-confirm-delete-dialog";

export function ConfirmDeleteDialog({
  sessionId,
  candidate,
  deleting,
  error,
  onCancel,
  onConfirm,
}: {
  sessionId: string;
  candidate: string;
  deleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { cancelRef, confirmRef } = useConfirmDeleteDialog({
    deleting,
    onCancel,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 px-4 py-6 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) onCancel();
      }}
    >
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-session-title"
        aria-describedby="delete-session-description"
        className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-2xl shadow-slate-950/30 dark:border-red-900/70 dark:bg-slate-950"
      >
        <DeleteDialogHeader sessionId={sessionId} candidate={candidate} />
        <ConfirmDeleteActions
          cancelRef={cancelRef}
          confirmRef={confirmRef}
          deleting={deleting}
          error={error}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      </section>
    </div>
  );
}
