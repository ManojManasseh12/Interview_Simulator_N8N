import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConfirmDeleteDialog } from "@/components/ConfirmDeleteDialog";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

describe("ConfirmDeleteDialog", () => {
  it("shows a destructive confirmation and focuses the safe action", () => {
    render(
      <ConfirmDeleteDialog
        sessionId="INT-123"
        candidate="Avery Candidate"
        deleting={false}
        error={null}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole("alertdialog").getAttribute("aria-modal")).toBe(
      "true",
    );
    expect(
      screen.getByRole("heading", { name: "Delete session INT-123?" }),
    ).toBeTruthy();
    expect(
      screen.getByText(/Avery Candidate's interview session/),
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Cancel" }),
    );
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("confirms deletion when the destructive action is selected", () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDeleteDialog
        sessionId="INT-123"
        candidate="Avery Candidate"
        deleting={false}
        error={null}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete Session" }));

    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("cancels on Escape and a backdrop click", () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDeleteDialog
        sessionId="INT-123"
        candidate="Avery Candidate"
        deleting={false}
        error={null}
        onCancel={onCancel}
        onConfirm={vi.fn()}
      />,
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();

    fireEvent.mouseDown(screen.getByRole("alertdialog").parentElement!);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("keeps the modal open while deleting and displays failures", () => {
    const onCancel = vi.fn();
    render(
      <ConfirmDeleteDialog
        sessionId="INT-123"
        candidate="Avery Candidate"
        deleting
        error="Network unavailable"
        onCancel={onCancel}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Network unavailable",
    );
    expect(
      (screen.getByRole("button", { name: "Deleting…" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
  });
});
