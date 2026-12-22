import type { FormEvent } from "react";

import type { Seniority } from "@/lib/api";
import { InterviewBriefFields } from "./InterviewBriefFields";
import { InterviewFormActions } from "./InterviewFormActions";

export function InterviewBriefForm({
  jobTitle,
  setJobTitle,
  seniority,
  setSeniority,
  jobDescription,
  setJobDescription,
  error,
  submitting,
  onSubmit,
  onFillExample,
}: {
  jobTitle: string;
  setJobTitle: (value: string) => void;
  seniority: Seniority;
  setSeniority: (value: Seniority) => void;
  jobDescription: string;
  setJobDescription: (value: string) => void;
  error: string | null;
  submitting: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onFillExample: () => void;
}) {
  return (
    <form
      onSubmit={onSubmit}
      className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-950"
    >
      <InterviewBriefFields
        jobTitle={jobTitle}
        setJobTitle={setJobTitle}
        seniority={seniority}
        setSeniority={setSeniority}
        jobDescription={jobDescription}
        setJobDescription={setJobDescription}
        error={error}
      />
      <InterviewFormActions
        submitting={submitting}
        onFillExample={onFillExample}
      />
    </form>
  );
}
