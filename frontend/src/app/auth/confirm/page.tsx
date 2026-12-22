"use client";

import { AuthConfirmPanel } from "./components/AuthConfirmPanel";
import { CuewiseLogo } from "@/components/brand-logo";
import { useAuthConfirm } from "./hooks/use-auth-confirm";

/**
 * Landing page for emailed sign-in links.
 *
 * Supabase links can arrive in three shapes, and this page handles all three:
 * `?code=` (PKCE), `?token_hash=&type=` (email OTP), and `#access_token=...`
 * (implicit, which supabase-js consumes automatically).
 */
export default function AuthConfirmPage() {
  const { status, error } = useAuthConfirm();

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

        <AuthConfirmPanel status={status} error={error} />
      </div>
    </main>
  );
}
