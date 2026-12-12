"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { useAuth } from "@/components/auth-provider";
import { api, type Seniority } from "@/lib/api";
import { getAccessToken } from "@/lib/supabase";

const SENIORITY_OPTIONS: {
  value: Seniority;
  label: string;
  hint: string;
}[] = [
  { value: "junior", label: "Junior", hint: "Foundations and guided problem solving" },
  { value: "mid", label: "Mid", hint: "Independent delivery and trade-offs" },
  { value: "senior", label: "Senior", hint: "Architecture, ambiguity, and leadership" },
];

const EXAMPLE = {
  job_title: "Backend Engineer",
  job_description:
    "Build and operate Python services on Postgres. Design REST APIs, model data, handle incidents, and review code. The team ships weekly and values clear written communication.",
  seniority: "mid" as Seniority,
};

export default function NewInterviewPage() {
  const router = useRouter();
  const { role, sessionId } = useAuth();
  const [jobTitle, setJobTitle] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [seniority, setSeniority] = useState<Seniority>("mid");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (role === "candidate" && sessionId) {
      router.replace(`/interviews/${encodeURIComponent(sessionId)}`);
    }
  }, [role, sessionId, router]);

  if (role === "candidate") {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Your interview
        </h1>
        {sessionId ? (
          <>
            <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
              Opening the interview you were invited to…
            </p>
            <Link
              href={`/interviews/${encodeURIComponent(sessionId)}`}
              className="mt-6 inline-block rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Open my interview
            </Link>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
              Only hiring managers can create interviews. You can open the
              interview you were invited to from your sessions page.
            </p>
            <Link
              href="/sessions"
              className="mt-6 inline-block rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Go to my sessions
            </Link>
          </>
        )}
      </main>
    );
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
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium uppercase tracking-widest text-zinc-500">
            Step 1 of 3 · interview brief
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Set up a new interview
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-zinc-600 dark:text-zinc-400">
            Fill in the role. These details become the interview brief: the
            model extracts weighted competencies and starts the first question
            from them.
          </p>
        </div>
        <Link
          href="/sessions"
          className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
        >
          Cancel
        </Link>
      </div>

      <form onSubmit={handleSubmit} className="mt-10 space-y-6">
        <div className="grid gap-6 sm:grid-cols-[1.4fr_1fr]">
          <label className="block">
            <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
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
              className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-500 dark:focus:ring-zinc-800"
            />
          </label>

          <label className="block">
            <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              Seniority
            </span>
            <select
              name="seniority"
              value={seniority}
              onChange={(event) => setSeniority(event.target.value as Seniority)}
              className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition-colors focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-800"
            >
              {SENIORITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <span className="mt-2 block text-xs text-zinc-500">
              {SENIORITY_OPTIONS.find((option) => option.value === seniority)?.hint}
            </span>
          </label>
        </div>

        <label className="block">
          <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Job description
          </span>
          <textarea
            name="job_description"
            value={jobDescription}
            onChange={(event) => setJobDescription(event.target.value)}
            required
            rows={8}
            placeholder="Describe the responsibilities, stack, and what a strong candidate should demonstrate. The more specific, the better the questions."
            className="mt-2 w-full resize-y rounded-lg border border-zinc-300 bg-white px-3.5 py-3 text-sm leading-6 text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-500 dark:focus:ring-zinc-800"
          />
          <span className="mt-2 block text-xs text-zinc-500">
            Used only to design this interview. Keep it factual — no personal data.
          </span>
        </label>

        {error && (
          <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            Could not create the interview: {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-zinc-200 pt-6 dark:border-zinc-800">
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-zinc-900 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            {submitting ? "Preparing your interview…" : "Create interview"}
          </button>
          <button
            type="button"
            onClick={fillExample}
            disabled={submitting}
            className="rounded-lg border border-zinc-300 px-5 py-3 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            Fill with example
          </button>
          <span className="text-xs text-zinc-500">
            {submitting
              ? "The model is reading the brief and drafting the first question."
              : "Usually takes a few seconds."}
          </span>
        </div>
      </form>

      <section className="mt-12 grid gap-4 sm:grid-cols-3">
        {[
          {
            step: "1",
            title: "You fill the brief",
            body: "Title, description, and seniority anchor the interview.",
          },
          {
            step: "2",
            title: "Answer live",
            body: "Each answer is scored and the next question adapts.",
          },
          {
            step: "3",
            title: "Get the report",
            body: "A competency report with a hire recommendation and PDF.",
          },
        ].map((item) => (
          <div
            key={item.step}
            className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800"
          >
            <span className="font-mono text-xs text-zinc-400">{item.step}</span>
            <h2 className="mt-1.5 text-sm font-medium text-zinc-900 dark:text-zinc-100">
              {item.title}
            </h2>
            <p className="mt-1 text-xs leading-5 text-zinc-500">{item.body}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
