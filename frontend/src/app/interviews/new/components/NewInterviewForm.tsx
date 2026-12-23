"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { useAuth } from "@/components/auth-provider";
import { Breadcrumb } from "@/components/ui";
import { api, type Seniority } from "@/lib/api";
import { getAccessToken } from "@/lib/supabase";
import { CandidateNewInterviewNotice } from "./CandidateNewInterviewNotice";
import { InterviewBriefForm } from "./InterviewBriefForm";
import { InterviewDesignAside } from "./InterviewDesignAside";
import { InterviewFormHeader } from "./InterviewFormHeader";
import { EXAMPLE } from "../utils/interview-form-options";

export function NewInterviewForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { role, sessionId } = useAuth();
  // "Invite again" reopens this form with the previous brief filled in.
  const [jobTitle, setJobTitle] = useState(
    () => searchParams.get("job_title") ?? "",
  );
  const [jobDescription, setJobDescription] = useState(
    () => searchParams.get("job_description") ?? "",
  );
  const [seniority, setSeniority] = useState<Seniority>(() => {
    const band = searchParams.get("seniority");
    return band === "junior" || band === "senior" ? band : "mid";
  });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (role === "candidate" && sessionId) {
      router.replace(`/interviews/${encodeURIComponent(sessionId)}`);
    }
  }, [role, sessionId, router]);

  if (role === "candidate") {
    return <CandidateNewInterviewNotice sessionId={sessionId} />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    setError(null);
    setSubmitting(true);
    try {
      const token = await getAccessToken();
      const state = await api.createSession(
        {
          job_title: jobTitle.trim(),
          job_description: jobDescription.trim(),
          seniority,
        },
        token,
      );
      router.push(
        `/interviews/${encodeURIComponent(state.session.session_id)}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setSubmitting(false);
    }
  }

  function fillExample() {
    setJobTitle(EXAMPLE.job_title);
    setJobDescription(EXAMPLE.job_description);
    setSeniority(EXAMPLE.seniority);
    setError(null);
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8">
      <Breadcrumb items={["Hiring workspace", "New interview"]} />

      <InterviewFormHeader />

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <InterviewBriefForm
          jobTitle={jobTitle}
          setJobTitle={setJobTitle}
          seniority={seniority}
          setSeniority={setSeniority}
          jobDescription={jobDescription}
          setJobDescription={setJobDescription}
          error={error}
          submitting={submitting}
          onSubmit={handleSubmit}
          onFillExample={fillExample}
        />

        <InterviewDesignAside />
      </div>
    </main>
  );
}
