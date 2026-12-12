"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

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
    <main className="mx-auto flex min-h-[60vh] w-full max-w-md flex-1 items-center justify-center px-6 py-16">
      <div className="w-full rounded-2xl border border-zinc-200 bg-white p-7 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
        {error ? (
          <>
            <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Sign-in failed
            </h1>
            <p className="mt-2 text-sm leading-6 text-red-700 dark:text-red-300">
              {error}
            </p>
            <Link
              href="/"
              className="mt-6 inline-block rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Back to sign in
            </Link>
          </>
        ) : (
          <>
            <div className="mx-auto mb-4 h-9 w-9 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-900 dark:border-zinc-700 dark:border-t-zinc-100" />
            <p className="text-sm text-zinc-600 dark:text-zinc-400">{status}</p>
          </>
        )}
      </div>
    </main>
  );
}
