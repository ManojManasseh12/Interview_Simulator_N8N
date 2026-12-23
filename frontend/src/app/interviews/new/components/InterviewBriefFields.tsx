import type { Seniority } from "@/lib/api";
import { INPUT_CLASS, SENIORITY_OPTIONS } from "../utils/interview-form-options";

export function InterviewBriefFields({
  jobTitle,
  setJobTitle,
  seniority,
  setSeniority,
  jobDescription,
  setJobDescription,
  error,
}: {
  jobTitle: string;
  setJobTitle: (value: string) => void;
  seniority: Seniority;
  setSeniority: (value: Seniority) => void;
  jobDescription: string;
  setJobDescription: (value: string) => void;
  error: string | null;
}) {
  return (
    <>
      <div className="grid gap-6 sm:grid-cols-[1.4fr_1fr]">
        <label className="block">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Job title
          </span>
          <input
            type="text"
            name="job_title"
            value={jobTitle}
            onChange={(event) => setJobTitle(event.target.value)}
            required
            maxLength={255}
            placeholder="e.g. Backend Engineer"
            className={INPUT_CLASS}
          />
        </label>

        <label className="block">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Seniority
          </span>
          <select
            name="seniority"
            value={seniority}
            onChange={(event) => setSeniority(event.target.value as Seniority)}
            className={INPUT_CLASS}
          >
            {SENIORITY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <span className="mt-2 block text-xs text-slate-500">
            {
              SENIORITY_OPTIONS.find((option) => option.value === seniority)
                ?.hint
            }
          </span>
        </label>
      </div>

      <label className="mt-6 block">
        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Job description
        </span>
        <textarea
          name="job_description"
          value={jobDescription}
          onChange={(event) => setJobDescription(event.target.value)}
          required
          rows={8}
          placeholder="Describe the responsibilities, stack, and what a strong candidate should demonstrate. The more specific, the better the questions."
          className={`${INPUT_CLASS} resize-y leading-6`}
        />
        <span className="mt-2 block text-xs text-slate-500">
          Used only to design this interview. Keep it factual — no personal
          data.
        </span>
      </label>

      {error && (
        <p className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          Could not create the interview: {error}
        </p>
      )}
    </>
  );
}
