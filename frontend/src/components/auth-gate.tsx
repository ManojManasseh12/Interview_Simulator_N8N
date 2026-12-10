"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { AuthPanel } from "@/components/auth-panel";
import { useAuth } from "@/components/auth-provider";

/**
 * Hide the app behind Supabase Auth when it is configured. With no
 * Supabase env vars this is a pass-through, so local development and the
 * test/demo flow keep working with the backend's `AUTH_DISABLED=true`.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { configured, loading, email } = useAuth();
  const pathname = usePathname();

  if (!configured) return <>{children}</>;

  // The emailed sign-in link must be able to finish signing in before the
  // gate decides that no session exists.
  if (pathname === "/auth/confirm") return <>{children}</>;

  if (loading) {
    return (
      <main className="flex min-h-[60vh] flex-1 items-center justify-center">
        <p className="text-sm text-zinc-500">Checking your session…</p>
      </main>
    );
  }

  if (!email) return <AuthPanel />;

  return <>{children}</>;
}
