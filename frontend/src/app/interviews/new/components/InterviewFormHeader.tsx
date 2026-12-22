import { Eyebrow } from "@/components/ui";
import { STEPS } from "../utils/interview-form-options";

export function InterviewFormHeader() {
  return (
    <>
      <div className="mt-5 max-w-2xl">
        <Eyebrow>Step 1 of 3</Eyebrow>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Create interview brief
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
          Fill in the role. These details become the interview brief: the model
          extracts weighted competencies and starts the first question from
          them.
        </p>
      </div>

      <ol className="mt-6 flex flex-wrap items-center gap-3">
        {STEPS.map((item) => (
          <li key={item.step} className="flex items-center gap-3">
            <span
              className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${
                item.active
                  ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300"
                  : "bg-white text-slate-400 ring-1 ring-inset ring-slate-200 dark:bg-slate-950 dark:text-slate-500 dark:ring-slate-800"
              }`}
            >
              <span className="font-mono text-[10px]">{item.step}</span>
              {item.label}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}
