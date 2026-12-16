"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";

import { useAuth } from "@/components/auth-provider";
import { Breadcrumb, Eyebrow } from "@/components/ui";
import { api, type Seniority } from "@/lib/api";
import { getAccessToken } from "@/lib/supabase";

const SENIORITY_OPTIONS: {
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

const EXAMPLE = {
  job_title: "Backend Engineer",
  job_description:
    "Build and operate Python services on Postgres. Design REST APIs, model data, handle incidents, and review code. The team ships weekly and values clear written communication.",
  seniority: "mid" as Seniority,
};

const STEPS = [
  { step: "01", label: "Interview brief", active: true },
  { step: "02", label: "Live interview", active: false },
  { step: "03", label: "Report", active: false },
];

const INPUT_CLASS =
  "mt-2 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-indigo-950";

export default function NewInterviewPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-12">
          <p className="text-sm text-slate-500">Loading interview brief…</p>
        </main>
      }
    >
      <NewInterviewForm />
    </Suspense>
  );
}

function NewInterviewForm() {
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
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        <Breadcrumb items={["Candidate portal", "Your interview"]} />
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-950">
          <Eyebrow>Session</Eyebrow>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Your interview
          </h1>
          {sessionId ? (
            <>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
                Opening the interview you were invited to…
              </p>
              <Link
                href={`/interviews/${encodeURIComponent(sessionId)}`}
                className="mt-6 inline-block rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
              >
                Open my interview
              </Link>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
                Only hiring managers can create interviews. You can open the
                interview you were invited to from your sessions page.
              </p>
              <Link
                href="/sessions"
                className="mt-6 inline-block rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
              >
                Go to my sessions
              </Link>
            </>
          )}
        </div>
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
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8">
      <Breadcrumb items={["Hiring workspace", "New interview"]} />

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

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-950"
        >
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
                onChange={(event) =>
                  setSeniority(event.target.value as Seniority)
                }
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

          <div className="mt-8 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-6 dark:border-slate-800">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
            >
              {submitting ? "Preparing your interview…" : "Create interview"}
            </button>
            <button
              type="button"
              onClick={fillExample}
              disabled={submitting}
              className="rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Fill with example
            </button>
            <Link
              href="/sessions"
              className="rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-500 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            >
              Cancel
            </Link>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            {submitting
              ? "The model is reading the brief and drafting the first question."
              : "Usually takes a few seconds."}
          </p>
        </form>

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
      </div>
    </main>
  );
}
