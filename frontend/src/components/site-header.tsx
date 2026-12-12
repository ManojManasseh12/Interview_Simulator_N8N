"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useAuth } from "@/components/auth-provider";

const managerLinks = [
  { href: "/", label: "Overview" },
  { href: "/interviews/new", label: "New interview" },
  { href: "/sessions", label: "Sessions" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const { configured, email, role, sessionId, signOut } = useAuth();

  const links =
    role === "candidate"
      ? sessionId
        ? [{ href: `/interviews/${sessionId}`, label: "My interview" }]
        : []
      : managerLinks;

  function isActive(href: string) {
    return href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <header className="border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/80">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="flex min-w-0 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-sm font-bold text-white dark:bg-white dark:text-zinc-900">
            AI
          </span>
          <span className="truncate text-xs font-semibold tracking-tight text-zinc-900 sm:text-sm dark:text-zinc-100">
            Adaptive Interview Simulator
          </span>
        </Link>

        <nav
          aria-label="Main navigation"
          className="flex min-w-0 flex-wrap items-center gap-1"
        >
          {links.map((link) => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-md px-3 py-2 text-sm transition-colors ${
                  active
                    ? "bg-zinc-100 font-medium text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
                }`}
              >
                {link.label}
              </Link>
            );
          })}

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
