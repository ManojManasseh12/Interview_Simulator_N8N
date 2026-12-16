import Link from "next/link";
import { connection } from "next/server";

import { CandidateRedirect } from "@/components/candidate-redirect";
import { Breadcrumb, Eyebrow } from "@/components/ui";
import { api, type Health } from "@/lib/api";
import {
  HERO_ACTIONS,
  HERO_BODY,
  HERO_HEADLINE,
  HERO_POINTS,
  READINESS_TITLE,
  WORKSPACE_LABEL,
} from "@/lib/marketing-copy";

export const instant = false;

async function loadHealth(): Promise<
  { health: Health; error: null } | { health: null; error: string }
> {
  try {
    return { health: await api.health(), error: null };
  } catch (error) {
    return {
      health: null,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

const STEPS = [
  {
    step: "01",
    title: "Describe the role",
    body: "Paste the brief. Cuewise turns it into weighted competencies and a strong opening question.",
  },
  {
    step: "02",
    title: "Run the conversation",
    body: "Every follow-up reacts to the last answer, so a strong candidate is pushed and a vague one is probed.",
  },
  {
    step: "03",
    title: "Review the evidence",
    body: "See scores, quoted answers and gaps per competency — then download the same report as a PDF.",
  },
];

export default async function Home() {
  await connection();
  const { health } = await loadHealth();

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8">
      <CandidateRedirect />
      <Breadcrumb items={[WORKSPACE_LABEL, "Overview"]} />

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

      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {READINESS_TITLE}
          </h2>
          <span
            className={`inline-flex items-center gap-2 text-xs font-semibold ${
              health
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-red-700 dark:text-red-400"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                health ? "bg-emerald-500" : "bg-red-500"
              }`}
            />
            {health ? "Ready" : "Offline"}
          </span>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <ReadinessCard
            label="Interview engine"
            value={health ? "Ready" : "Unavailable"}
            detail={
              health
                ? "Adaptive follow-ups enabled"
                : "Start the interview service and refresh"
            }
            bad={!health}
          />
          <ReadinessCard
            label="Response storage"
            value={health ? "Connected" : "—"}
            detail="Each answer is saved with its turn"
          />
          <ReadinessCard
            label="Session rules"
            value={
              health
                ? `${health.rules.min_turns}–${health.rules.max_turns} turns`
                : "—"
            }
            detail={
              health
                ? `Up to ${health.rules.max_probes_per_competency} follow-ups per topic`
                : "Rules load with the interview service"
            }
          />
        </div>

        {!health && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            The interview engine is offline. Start the backend and refresh this
            page.
          </p>
        )}
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          How it works
        </h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-3">
          {STEPS.map((item) => (
            <li
              key={item.step}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950"
            >
              <Eyebrow>{item.step} / Process</Eyebrow>
              <h3 className="mt-2 font-semibold text-slate-900 dark:text-slate-100">
                {item.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
                {item.body}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}

function ProductPreview() {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-5 shadow-2xl backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-200">
          Live interview
        </span>
        <span className="rounded-full border border-white/15 px-2.5 py-1 text-[10px] font-semibold text-slate-300">
          Turn 4 of 9
        </span>
      </div>
      <p className="mt-4 text-base font-medium leading-7 text-white">
        “How would you keep a rate limiter correct when several API instances
        share the same counter?”
      </p>
      <div className="mt-4 rounded-xl border border-white/10 bg-slate-950/50 p-3.5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-600 dark:text-slate-400">
          Candidate answer
        </p>
        <p className="mt-1.5 text-xs leading-5 text-slate-300">
          “I’d use Redis with an atomic token-bucket script, and key it per
          tenant so one noisy client can’t drain everyone else.”
        </p>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-[10px] font-semibold">
        <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-emerald-300">
          API design · 4.0
        </span>
        <span className="rounded-lg bg-white/5 px-2.5 py-1.5 text-slate-300">
          Evidence quoted
        </span>
      </div>
      <div className="mt-3 flex gap-1.5" aria-hidden="true">
        {[38, 62, 48, 84, 55, 72, 44, 66, 52].map((height, index) => (
          <span
            key={index}
            className="w-full rounded-sm bg-indigo-400/70"
            style={{ height: `${height / 4}px` }}
          />
        ))}
      </div>
    </div>
  );
}

function ReadinessCard({
  label,
  value,
  detail,
  bad = false,
}: {
  label: string;
  value: string;
  detail: string;
  bad?: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950">
      <Eyebrow>{label}</Eyebrow>
      <p
        className={`mt-3 text-2xl font-semibold tracking-tight ${
          bad
            ? "text-red-700 dark:text-red-400"
            : "text-slate-900 dark:text-slate-50"
        }`}
      >
        {value}
      </p>
      <p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-400">
        {detail}
      </p>
    </div>
  );
}
