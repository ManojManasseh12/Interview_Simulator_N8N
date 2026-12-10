import Link from "next/link";
import { connection } from "next/server";

import { CandidateRedirect } from "@/components/candidate-redirect";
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

export default async function Home() {
  await connection();
  const { health, error } = await loadHealth();

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-16">
      <CandidateRedirect />
      <section className="max-w-2xl">
        <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">
          Next.js frontend · FastAPI backend
        </p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight text-zinc-900 sm:text-5xl dark:text-zinc-50">
          Adaptive interviews that actually listen.
        </h1>
        <p className="mt-5 text-lg leading-8 text-zinc-600 dark:text-zinc-400">
          Create a role, answer live questions, and get a scored competency
          report. Questions adapt to each answer with probe, advance, and
          escalate decisions.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/interviews/new"
            className="rounded-lg bg-zinc-900 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            Start an interview
          </Link>
          <Link
            href="/sessions"
            className="rounded-lg border border-zinc-300 px-5 py-3 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            View sessions
          </Link>
          <a
            href={`${process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8000"}/docs`}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-zinc-300 px-5 py-3 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            API docs
          </a>
        </div>
      </section>

      <section className="mt-14 grid gap-4 sm:grid-cols-3">
        <StatusCard
          title="Backend"
          value={health ? "Online" : "Unavailable"}
          tone={health ? "ok" : "error"}
          detail={health ? health.service : (error ?? "No response")}
        />
        <StatusCard
          title="Database"
          value={health ? health.database : "—"}
          tone="neutral"
          detail={health ? `Auth ${health.auth ?? (health.auth_disabled ? "disabled" : "enabled")}` : "No response"}
        />
        <StatusCard
          title="Interview rules"
          value={health ? `${health.rules.min_turns}–${health.rules.max_turns} turns` : "—"}
          tone="neutral"
          detail={
            health
              ? `${health.rules.max_probes_per_competency} probes per competency`
              : "No response"
          }
        />
      </section>

      {!health && (
        <p className="mt-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Start the backend with{" "}
          <code className="font-mono">cd backend &amp;&amp; ../.venv/bin/python -m uvicorn app.api.main:create_app --factory --port 8000</code>{" "}
          and refresh this page.
        </p>
      )}

      <section className="mt-16">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-500">
          How it works
        </h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-3">
          {[
            {
              step: "01",
              title: "Create a role",
              body: "Submit a job title, description, and seniority. Claude extracts weighted competencies.",
            },
            {
              step: "02",
              title: "Answer adaptively",
              body: "Every answer is scored and classified as probe, advance, escalate, or redirect.",
            },
            {
              step: "03",
              title: "Read the report",
              body: "A scored competency report explains the hire decision and is downloadable as PDF.",
            },
          ].map((item) => (
            <li
              key={item.step}
              className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800"
            >
              <span className="font-mono text-xs text-zinc-400">{item.step}</span>
              <h3 className="mt-2 font-medium text-zinc-900 dark:text-zinc-100">
                {item.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                {item.body}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}

function StatusCard({
  title,
  value,
  detail,
  tone,
}: {
  title: string;
  value: string;
  detail: string;
  tone: "ok" | "error" | "neutral";
}) {
  const toneClass =
    tone === "ok"
      ? "bg-emerald-500"
      : tone === "error"
        ? "bg-red-500"
        : "bg-zinc-400";

  return (
    <div className="rounded-xl border border-zinc-200 p-5 dark:border-zinc-800">
      <div className="flex items-center gap-2">
        <span className={`h-2 w-2 rounded-full ${toneClass}`} />
        <span className="text-xs font-medium uppercase tracking-wider text-zinc-500">
          {title}
        </span>
      </div>
      <p className="mt-3 text-xl font-semibold text-zinc-900 dark:text-zinc-50">
        {value}
      </p>
      <p className="mt-1 break-words text-sm text-zinc-500">{detail}</p>
    </div>
  );
}
