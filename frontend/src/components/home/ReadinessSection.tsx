import { Eyebrow } from "@/components/ui";
import type { Health } from "@/lib/api";
import { READINESS_TITLE } from "./marketing-copy";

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

export function ReadinessSection({ health }: { health: Health | null }) {
  return (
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
  );
}
