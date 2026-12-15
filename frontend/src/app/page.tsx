import Link from "next/link";
import { connection } from "next/server";

import { CandidateRedirect } from "@/components/candidate-redirect";
import { Breadcrumb, Eyebrow } from "@/components/ui";
import { api, type Health } from "@/lib/api";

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
    title: "Role Brief",
    body: "Define the role and extract weighted competencies.",
  },
  {
    step: "02",
    title: "Live Adaptive Evaluation",
    body: "Follow-up questions respond to what the candidate says.",
  },
  {
    step: "03",
    title: "Competency Scorecard & PDF",
    body: "Review turn-level evidence and download a report.",
  },
];

export default async function Home() {
  await connection();
  const { health, error } = await loadHealth();

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8">
      <CandidateRedirect />
      <Breadcrumb items={["Hiring workspace", "Overview"]} />

      <section className="mt-5 rounded-2xl bg-slate-900 p-8 text-white sm:p-10 dark:bg-slate-950 dark:ring-1 dark:ring-slate-800">
        <div className="flex items-start justify-between gap-4">
          <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-indigo-200">
            Cuewise · Interviews that listen
          </span>
          <span className="hidden font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400 sm:block">
            Workspace / 01
          </span>
        </div>

        <h1 className="mt-8 max-w-3xl text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
          Interviews that listen.
          <br />
          Better hiring decisions.
        </h1>
        <p className="mt-5 max-w-2xl text-sm leading-7 text-slate-300 sm:text-base">
          Cuewise is an Adaptive Interview Simulator: create role-specific
          interviews that respond to each candidate and produce evidence your
          team can review.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/interviews/new"
            className="rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-100"
          >
            Create New Interview
          </Link>
          <Link
            href="/sessions"
            className="rounded-lg bg-indigo-100 px-5 py-2.5 text-sm font-semibold text-indigo-700 transition-colors hover:bg-indigo-200"
          >
            View All Sessions
          </Link>
          <a
            href={`${process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8000"}/docs`}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-white/10"
          >
            API docs
          </a>
        </div>
      </section>

      <section className="mt-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            System readiness
          </h2>
          <span
            className={`inline-flex items-center gap-2 text-xs font-semibold ${
              health
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-red-700 dark:text-red-400"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                health ? "bg-emerald-500" : "bg-red-500"
              }`}
            />
            {health ? "Operational" : "Offline"}
          </span>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <ReadinessCard
            label="API status"
            value={health ? "Online" : "Unavailable"}
            detail={health ? health.service : (error ?? "No response")}
            bad={!health}
          />
          <ReadinessCard
            label="Storage backend"
            value={health ? health.database : "—"}
            detail={
              health
                ? `Auth ${health.auth ?? (health.auth_disabled ? "disabled" : "enabled")}`
                : "No response"
            }
          />
          <ReadinessCard
            label="Interview rules"
            value={
              health
                ? `${health.rules.min_turns}–${health.rules.max_turns} turns`
                : "—"
            }
            detail={
              health
                ? `Max ${health.rules.max_probes_per_competency} probes per competency`
                : "No response"
            }
          />
        </div>

        {!health && (
          <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            Start the backend with{" "}
            <code className="font-mono text-xs">
              cd backend &amp;&amp; ../.venv/bin/python -m uvicorn
              app.api.main:create_app --factory --port 8000
            </code>{" "}
            and refresh this page.
          </p>
        )}
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
          How Cuewise Works
        </h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-3">
          {STEPS.map((item) => (
            <li
              key={item.step}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950"
            >
              <Eyebrow>
                {item.step} / Process
              </Eyebrow>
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
      <p className="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">
        {detail}
      </p>
    </div>
  );
}
