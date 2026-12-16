"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useAuth } from "@/components/auth-provider";
import { BrandLink } from "@/components/brand-logo";

const managerLinks = [
  { href: "/", label: "Overview" },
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

  const signedOut = configured && !email && !role;
  const sublabel =
    role === "candidate"
      ? "Candidate portal"
      : role === "admin"
        ? "Hiring workspace"
        : "Interviews that listen";

  function isActive(href: string) {
    return href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <BrandLink sublabel={sublabel} />

        <nav
          aria-label="Main navigation"
          className="flex min-w-0 flex-wrap items-center gap-2"
        >
          {links.map((link) => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? "border-indigo-100 bg-indigo-50 text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-300"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
                }`}
              >
                {link.label}
              </Link>
            );
          })}

          {signedOut && (
            <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              Secure sign-in
            </span>
          )}

          {email && (
            <div className="ml-1 flex items-center gap-2 border-l border-slate-200 pl-3 dark:border-slate-800">
              <div className="hidden text-right sm:block">
                <p className="max-w-[16rem] truncate text-xs font-medium text-slate-700 dark:text-slate-300">
                  {email}
                </p>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-600 dark:text-slate-400">
                  {role === "candidate" ? "Candidate" : "Hiring manager"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900"
              >
                Sign out
              </button>
            </div>
          )}

          {!configured && (
            <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              Local workspace
            </span>
          )}
        </nav>
      </div>
    </header>
  );
}
