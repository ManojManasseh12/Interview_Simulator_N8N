"use client";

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

export function useAuthConfirm() {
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

  return { status, error };
}
