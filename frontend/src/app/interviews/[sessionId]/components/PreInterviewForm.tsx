"use client";

import { useState, type FormEvent } from "react";

import type { CandidateProfileInput } from "@/lib/api";
import { Eyebrow } from "@/components/ui";
import { ProfileFields } from "./ProfileFields";
import { validateProfile } from "../utils/profile-validation";

export function PreInterviewForm({
  expiresAt,
  starting,
  error,
  onSubmit,
}: {
  expiresAt: string | null;
  starting: boolean;
  error: string | null;
  onSubmit: (profile: CandidateProfileInput) => void;
}) {
  const [currentRole, setCurrentRole] = useState("");
  const [years, setYears] = useState("");
  const [skills, setSkills] = useState("");
  const [bio, setBio] = useState("");
  const [consent, setConsent] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const expiryLabel = (() => {
    if (!expiresAt) return null;
    const date = new Date(expiresAt);
    return Number.isNaN(date.getTime()) ? null : date.toLocaleString();
  })();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    const result = validateProfile({
      currentRole,
      years,
      skills,
      bio,
      consent,
    });
    if (result.profile === undefined) {
      setLocalError(result.error);
      return;
    }
    onSubmit(result.profile);
  }

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-950">
      <Eyebrow>Before you start</Eyebrow>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
        Tell us about your background
      </h2>
      <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
        The interviewer uses this to ask questions that fit your experience. Your
        answers are scored only on what you say in the interview.
      </p>
      {expiryLabel && (
        <p className="mt-2 text-xs text-slate-500">
          This invite expires {expiryLabel}.
        </p>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <ProfileFields
          currentRole={currentRole}
          setCurrentRole={setCurrentRole}
          years={years}
          setYears={setYears}
          skills={skills}
          setSkills={setSkills}
          bio={bio}
          setBio={setBio}
        />

        <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-400">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-400 dark:border-slate-600"
          />
          <span>
            I consent to this interview being scored and shared with the hiring
            manager. I understand the transcript is stored with the session.
          </span>
        </label>

        {(localError || error) && (
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
            {localError || error}
          </p>
        )}

        <button
          type="submit"
          disabled={starting}
          className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 dark:disabled:bg-slate-800"
        >
          {starting ? "Preparing your questions…" : "Start the interview"}
        </button>
      </form>
    </section>
  );
}
