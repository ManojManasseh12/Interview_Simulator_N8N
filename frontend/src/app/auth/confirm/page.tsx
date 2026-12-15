"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { CuewiseLogo } from "@/components/brand-logo";
import { getSupabase } from "@/lib/supabase";

type EmailOtpType =
  | "signup"
  | "invite"
  | "magiclink"
  | "recovery"
  | "email_change"
  | "email";

/**
 * Landing page for emailed sign-in links.
 *
 * Supabase links can arrive in three shapes, and this page handles all three:
 * `?code=` (PKCE), `?token_hash=&type=` (email OTP), and `#access_token=...`
 * (implicit, which supabase-js consumes automatically).
 */
export default function AuthConfirmPage() {
  const router = useRouter();
  const [status, setStatus] = useState("Signing you in…");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = getSupabase();

    async function run() {
      if (!supabase) {
        setError("Authentication is not configured.");
        return;
      }

      const url = new URL(window.location.href);
      const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
      const description =
        url.searchParams.get("error_description") ??
        hash.get("error_description");
      if (description) {
        setError(description);
        return;
      }

      try {
        const code = url.searchParams.get("code");
        const tokenHash = url.searchParams.get("token_hash");
        const otpType = url.searchParams.get("type");

        if (code) {
          const { error: exchangeError } =
            await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) throw exchangeError;
        } else if (tokenHash && otpType) {
          const { error: otpError } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: otpType as EmailOtpType,
          });
          if (otpError) throw otpError;
        }

        // The implicit flow (#access_token=…) is picked up by supabase-js
        // when the client initialises; give it a moment to land.
        let session = (await supabase.auth.getSession()).data.session;
        for (let attempt = 0; !session && attempt < 10; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 200));
          session = (await supabase.auth.getSession()).data.session;
        }
        if (!session) {
          throw new Error("This sign-in link is invalid or has expired.");
        }

        if (cancelled) return;
        setStatus("Signed in. Redirecting…");
        const next = url.searchParams.get("next") ?? "/sessions";
        const safeNext =
          next.startsWith("/") && !next.startsWith("//") ? next : "/sessions";
        router.replace(safeNext);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not sign you in.",
          );
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [router]);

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

        {error ? (
          <div className="mt-6">
            <div
              role="alert"
              className="rounded-xl bg-amber-50 px-4 py-3.5 dark:bg-amber-950/40"
            >
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                Link expired or already used?
              </p>
              <p className="mt-1 text-sm text-amber-700 dark:text-amber-300">
                {error} Return to sign-in to request a fresh link.
              </p>
            </div>
            <Link
              href="/"
              className="mt-4 block rounded-lg border border-slate-200 bg-white py-2.5 text-center text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Back to Sign In
            </Link>
          </div>
        ) : (
          <div className="mt-6 rounded-xl bg-indigo-50 px-5 py-5 dark:bg-indigo-950/40">
            <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-300">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-indigo-300 border-t-indigo-600 dark:border-indigo-800 dark:border-t-indigo-300" />
              Verifying link
            </p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
              Authenticating magic link…
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-slate-600 dark:text-slate-300">
              We&apos;re verifying your invitation. You&apos;ll be taken to your
              interview when verification is complete.
            </p>
            <p className="sr-only" aria-live="polite">
              {status}
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
