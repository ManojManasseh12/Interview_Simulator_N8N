"use client";

import Link from "next/link";

import { useAuth } from "@/components/auth-provider";

const managerLinks = [
  { href: "/", label: "Overview" },
  { href: "/interviews/new", label: "New interview" },
  { href: "/sessions", label: "Sessions" },
];

export function SiteHeader() {
  const { configured, email, role, sessionId, signOut } = useAuth();

  const links =
    role === "candidate"
      ? sessionId
        ? [{ href: `/interviews/${sessionId}`, label: "My interview" }]
        : []
      : managerLinks;

  return (
    <header className="border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/80">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-6">
        <Link href="/" className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-900 text-sm font-bold text-white dark:bg-white dark:text-zinc-900">
            AI
          </span>
          <span className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Adaptive Interview Simulator
          </span>
        </Link>

        <nav className="flex items-center gap-1">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="rounded-md px-3 py-2 text-sm text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
            >
              {link.label}
            </Link>
          ))}

          {configured && email && (
            <div className="ml-2 flex items-center gap-2 border-l border-zinc-200 pl-3 dark:border-zinc-800">
              <span
                className="hidden max-w-[14rem] truncate text-xs text-zinc-500 sm:block"
                title={email}
              >
                {email}
              </span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                Sign out
              </button>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
