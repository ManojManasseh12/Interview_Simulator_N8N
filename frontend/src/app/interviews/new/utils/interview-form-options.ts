import type { Seniority } from "@/lib/api";

export const SENIORITY_OPTIONS: {
  value: Seniority;
  label: string;
  hint: string;
}[] = [
  {
    value: "junior",
    label: "Junior",
    hint: "Foundations and guided problem solving",
  },
  {
    value: "mid",
    label: "Mid",
    hint: "Independent delivery and trade-offs",
  },
  {
    value: "senior",
    label: "Senior",
    hint: "Architecture, ambiguity, and leadership",
  },
];

export const EXAMPLE = {
  job_title: "Backend Engineer",
  job_description:
    "Build and operate Python services on Postgres. Design REST APIs, model data, handle incidents, and review code. The team ships weekly and values clear written communication.",
  seniority: "mid" as Seniority,
};

export const STEPS = [
  { step: "01", label: "Interview brief", active: true },
  { step: "02", label: "Live interview", active: false },
  { step: "03", label: "Report", active: false },
];

export const INPUT_CLASS =
  "mt-2 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-indigo-950";
