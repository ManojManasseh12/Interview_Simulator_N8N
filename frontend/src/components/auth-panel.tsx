"use client";

import { CuewiseLogo } from "@/components/brand-logo";
import { AuthAlternativeMethods } from "@/components/auth/AuthAlternativeMethods";
import { AuthCredentialsForm } from "@/components/auth/AuthCredentialsForm";
import { AuthModeTabs } from "@/components/auth/AuthModeTabs";
import { useAuthPanel } from "@/components/auth/use-auth-panel";

/**
 * Sign in / create account screen shown when Supabase Auth is configured
 * and no session exists. UI only: it talks to the auth project and holds no
 * secrets; the backend verifies every issued token independently.
 */
export function AuthPanel() {
  const auth = useAuthPanel();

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

        <AuthModeTabs mode={auth.mode} onSwitch={auth.switchMode} />

        {auth.mode === "signup" && (
          <div className="mt-4 rounded-lg bg-sky-50 px-4 py-3 dark:bg-sky-950/40">
            <p className="text-sm font-semibold text-sky-800 dark:text-sky-200">
              We&apos;ll verify your work email
            </p>
            <p className="mt-0.5 text-sm text-sky-700 dark:text-sky-300">
              Check your inbox after creating your account.
            </p>
          </div>
        )}

        <AuthCredentialsForm
          mode={auth.mode}
          email={auth.email}
          setEmail={auth.setEmail}
          password={auth.password}
          setPassword={auth.setPassword}
          error={auth.error}
          info={auth.info}
          busy={auth.busy}
          onSubmit={auth.handleSubmit}
        />

        <AuthAlternativeMethods
          busy={auth.busy}
          onGoogle={() => void auth.handleGoogle()}
          onMagicLink={() => void auth.handleMagicLink()}
        />

        <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">
          Invited candidate? Use the email address on your invitation.
        </p>
      </div>
    </main>
  );
}
