import { Eyebrow } from "@/components/ui";

export function InterviewDesignAside() {
  return (
    <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <Eyebrow>Interview design</Eyebrow>
        <h2 className="mt-2 text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
          What gets generated
        </h2>
        <ul className="mt-4 space-y-3 text-sm leading-6 text-slate-600 dark:text-slate-400">
          {[
            "Weighted competencies extracted from the brief.",
            "A first question targeted at the role and seniority.",
            "Adaptive follow-ups driven by each answer.",
            "A scored competency report with a PDF.",
          ].map((item) => (
            <li key={item} className="flex gap-2.5">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
              {item}
            </li>
          ))}
        </ul>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-xs leading-5 text-slate-500 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-600 dark:text-slate-400">
          Note
        </p>
        <p className="mt-2">
          The candidate sees a neutral version of the interview. Scores,
          strengths, and gaps are only shown in reviewer mode.
        </p>
      </section>
    </aside>
  );
}
