"use client";

import { useState } from "react";

import { CuewiseLogo } from "@/components/brand-logo";
import { getSupabase, sendMagicLink, signIn, signUp } from "@/lib/supabase";

/**
 * Sign in / create account screen shown when Supabase Auth is configured
 * and no session exists. UI only: it talks to the auth project and holds no
 * secrets; the backend verifies every issued token independently.
 */
export function AuthPanel() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  /** Google sign-in: redirects to Google, then back to this origin (which
   * must be allow-listed in the Supabase project's URL Configuration). The
   * AuthProvider picks the session up on return. */
  async function handleGoogle() {
    const supabase = getSupabase();
    if (!supabase) return;
    setError(null);
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (oauthError) setError(oauthError.message);
  }

  async function handleMagicLink() {
    if (!email.trim()) {
      setError("Enter your email first, then request a sign-in link.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const failure = await sendMagicLink(email.trim());
      if (failure) {
        setError(failure);
        return;
      }
      setInfo(
        "Check your inbox. The link signs you in and brings you back to the app.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);

    if (!email.trim() || password.length < 6) {
      setError("Enter an email and a password of at least 6 characters.");
      return;
    }

    setBusy(true);
    try {
      const failure =
        mode === "signin"
          ? await signIn(email.trim(), password)
          : await signUp(email.trim(), password);
      if (failure) {
        setError(failure);
        return;
      }
      // Sign-up with "Confirm email" OFF signs the user straight in; with it
      // ON the user must click the emailed link, so show a notice.
      if (mode === "signup") {
        setInfo(
          "Account created. If email confirmation is enabled, click the link in your inbox — otherwise you are already signed in.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: "signin" | "signup") {
    setMode(next);
    setError(null);
    setInfo(null);
  }

  const inputClass =
    "w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-indigo-950";

  return (
    <main className="sig-grid flex min-h-[calc(100vh-8rem)] flex-1 items-center justify-center px-4 py-14">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-[0_18px_60px_-30px_rgba(15,23,42,0.35)] sm:p-9 dark:border-slate-800 dark:bg-slate-950">
        <CuewiseLogo />
        <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-400">
          Interviews that listen
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Cuewise
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          Adaptive Interview Simulator — a structured, adaptive technical
          interview experience.
        </p>

        <div
          role="tablist"
          aria-label="Authentication mode"
          className="mt-6 grid grid-cols-2 gap-2"
        >
          {(
            [
              ["signin", "Sign In"],
              ["signup", "Create Account"],
            ] as const
          ).map(([value, label]) => {
            const active = mode === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchMode(value)}
                className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                  active
                    ? "border-indigo-100 bg-indigo-50 text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-300"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {mode === "signup" && (
          <div className="mt-4 rounded-lg bg-sky-50 px-4 py-3 dark:bg-sky-950/40">
            <p className="text-sm font-semibold text-sky-800 dark:text-sky-200">
              We&apos;ll verify your work email
            </p>
            <p className="mt-0.5 text-sm text-sky-700 dark:text-sky-300">
              Check your inbox after creating your account.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="auth-email"
              className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-slate-300"
            >
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@company.com"
              className={inputClass}
            />
          </div>
          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-sm font-semibold text-slate-700 dark:text-slate-300"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={
                mode === "signin" ? "current-password" : "new-password"
              }
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 6 characters"
              className={inputClass}
            />
            {mode === "signup" && (
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Use at least 6 characters.
              </p>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
            >
              {error}
            </div>
          )}
          {info && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
              {info}
            </div>
          )}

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

        <div className="mt-5">
          <div className="relative text-center">
            <span className="absolute inset-x-0 top-1/2 h-px bg-slate-200 dark:bg-slate-800" />
            <span className="relative bg-white px-2 text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:bg-slate-950">
              or
            </span>
          </div>
          <button
            type="button"
            onClick={handleGoogle}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 5.04c1.62 0 3.06.56 4.2 1.64l3.12-3.12C17.46 1.8 14.96.75 12 .75 7.62.75 3.84 3.22 2.04 6.8l3.66 2.84C6.54 7.14 9.03 5.04 12 5.04z"
              />
              <path
                fill="#4285F4"
                d="M23.25 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.3c-.27 1.48-1.11 2.73-2.36 3.57l3.62 2.81c2.12-1.96 3.69-4.85 3.69-8.62z"
              />
              <path
                fill="#FBBC05"
                d="M5.7 14.36a7.2 7.2 0 0 1 0-4.72L2.04 6.8a11.26 11.26 0 0 0 0 10.4l3.66-2.84z"
              />
              <path
                fill="#34A853"
                d="M12 23.25c3.04 0 5.6-1 7.46-2.72l-3.62-2.81c-1 .68-2.29 1.08-3.84 1.08-2.97 0-5.46-2.1-6.3-4.9l-3.66 2.84c1.8 3.58 5.58 6.51 9.96 6.51z"
              />
            </svg>
            Continue with Google
          </button>

          <button
            type="button"
            onClick={() => void handleMagicLink()}
            disabled={busy}
            className="mt-3 w-full rounded-lg border border-slate-200 bg-white py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Email me a sign-in link
          </button>
        </div>

        <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
          Invited candidate? Use the email address on your invitation.
        </p>
      </div>
    </main>
  );
}
