import type { Decision } from "@/lib/api";

export const DECISION_LABELS: Record<Decision, string> = {
  probe: "Probe",
  advance: "Advance",
  escalate: "Escalate",
  redirect: "Redirect",
};

export const DECISION_CLASSES: Record<Decision, string> = {
  probe:
    "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/10 dark:bg-amber-950/40 dark:text-amber-300",
  advance:
    "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10 dark:bg-emerald-950/40 dark:text-emerald-300",
  escalate:
    "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/10 dark:bg-sky-950/40 dark:text-sky-300",
  redirect:
    "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-600/10 dark:bg-slate-800 dark:text-slate-300",
};
