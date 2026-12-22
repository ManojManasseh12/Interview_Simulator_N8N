import type { FormEvent } from "react";

import { AuthFeedback } from "./AuthFeedback";
import { AuthFields } from "./AuthFields";

export function AuthCredentialsForm({
  mode,
  email,
  setEmail,
  password,
  setPassword,
  error,
  info,
  busy,
  onSubmit,
}: {
  mode: "signin" | "signup";
  email: string;
  setEmail: (value: string) => void;
  password: string;
  setPassword: (value: string) => void;
  error: string | null;
  info: string | null;
  busy: boolean;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <form onSubmit={onSubmit} className="mt-5 space-y-4">
      <AuthFields
        mode={mode}
        email={email}
        setEmail={setEmail}
        password={password}
        setPassword={setPassword}
      />

      <AuthFeedback error={error} info={info} />

      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
      >
        {busy
          ? "Please wait…"
          : mode === "signin"
            ? "Sign In to Workspace"
            : "Create My Account"}
      </button>
    </form>
  );
}
