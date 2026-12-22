import Link from "next/link";

import {
  HERO_ACTIONS,
  HERO_BODY,
  HERO_HEADLINE,
  HERO_POINTS,
} from "./marketing-copy";
import { ProductPreview } from "./ProductPreview";

export function HeroSection() {
  return (
    <section className="mt-5 overflow-hidden rounded-2xl bg-slate-900 p-8 text-white sm:p-10 dark:bg-slate-950 dark:ring-1 dark:ring-slate-800">
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div>
          <h1 className="max-w-2xl text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
            {HERO_HEADLINE}
          </h1>
          <p className="mt-5 max-w-xl text-sm leading-7 text-slate-300 sm:text-base">
            {HERO_BODY}
          </p>

          <ul className="mt-6 space-y-2.5">
            {HERO_POINTS.map((point) => (
              <li
                key={point}
                className="flex items-start gap-2.5 text-sm text-slate-200"
              >
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-300"
                >
                  <svg
                    viewBox="0 0 20 20"
                    className="h-3.5 w-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m4.5 10.5 3.5 3.5 7.5-8" />
                  </svg>
                </span>
                {point}
              </li>
            ))}
          </ul>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/interviews/new"
              className="rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-100"
            >
              {HERO_ACTIONS.primary}
            </Link>
            <Link
              href="/sessions"
              className="rounded-lg bg-indigo-100 px-5 py-2.5 text-sm font-semibold text-indigo-700 transition-colors hover:bg-indigo-200"
            >
              {HERO_ACTIONS.secondary}
            </Link>
          </div>
        </div>

        <ProductPreview />
      </div>
    </section>
  );
}
