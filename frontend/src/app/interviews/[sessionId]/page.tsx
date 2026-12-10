"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from "react";

import {
  api,
  type CandidateProfileInput,
  type Decision,
  type InterviewReport,
  type InterviewSession,
  type TurnLog,
} from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { getAccessToken } from "@/lib/supabase";

const DECISION_LABELS: Record<Decision, string> = {
  probe: "Probe",
  advance: "Advance",
  escalate: "Escalate",
  redirect: "Redirect",
};

const DECISION_CLASSES: Record<Decision, string> = {
  probe: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  advance:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  escalate: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200",
  redirect: "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300",
};

const RECOMMENDATION_CLASSES: Record<string, string> = {
  hire: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  maybe: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  "no-hire": "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
};

function scoreClass(score: number): string {
  if (score >= 4) {
    return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
  }
  if (score === 3) {
    return "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200";
  }
  return "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200";
}

export default function InterviewPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;
  const { role } = useAuth();
  const canManage = role !== "candidate";

  const [session, setSession] = useState<InterviewSession | null>(null);
  const [report, setReport] = useState<InterviewReport | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const loadReport = useCallback(async (id: string) => {
    setReportError(null);
    try {
      const token = await getAccessToken();
      setReport(await api.getReport(id, token));
    } catch (err) {
      setReportError(err instanceof Error ? err.message : "Unknown error");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoadError(null);
      try {
        const token = await getAccessToken();
        const data = await api.getSession(sessionId, token);
        if (cancelled) return;
        setSession(data);
        if (data.completed) void loadReport(sessionId);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Unknown error");
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [sessionId, loadReport]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = answer.trim();
    if (!trimmed || submitting) return;

    setAnswerError(null);
    setSubmitting(true);
    try {
      const token = await getAccessToken();
      const result = await api.submitAnswer(sessionId, trimmed, token);
      setSession(result.state);
      setAnswer("");
      if (result.completed) void loadReport(sessionId);
    } catch (err) {
      setAnswerError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStart(profile: CandidateProfileInput) {
    if (starting) return;
    setStartError(null);
    setStarting(true);
    try {
      const token = await getAccessToken();
      const state = await api.startSession(sessionId, profile, token);
      setSession(state);
    } catch (err) {
      setStartError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setStarting(false);
    }
  }

  async function downloadPdf() {
    setDownloading(true);
    setAnswerError(null);
    try {
      const token = await getAccessToken();
      const blob = await api.fetchReportPdf(sessionId, token);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${sessionId}_interview_report.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setAnswerError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDownloading(false);
    }
  }

  if (loadError) {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          Could not load this interview: {loadError}
        </p>
        <div className="mt-6 flex gap-3">
          <Link
            href="/sessions"
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            Back to sessions
          </Link>
          <Link
            href="/interviews/new"
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            New interview
          </Link>
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <p className="text-sm text-zinc-500">Loading interview…</p>
      </main>
    );
  }

  const invited = session.session.status === "invited";
  const lastTurn =
    session.history.length > 0
      ? session.history[session.history.length - 1]
      : null;
  const askedCompetencies = new Set(
    session.history.map((entry) => entry.competency),
  );

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-zinc-500">
            {session.session.session_id}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            {session.session.job_title}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-zinc-100 px-2.5 py-1 font-medium capitalize text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
              {session.session.seniority}
            </span>
            <span className="rounded-full bg-zinc-100 px-2.5 py-1 font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
              {invited
                ? "Invited · not started"
                : session.completed
                  ? "Completed"
                  : `Turn ${session.history.length + 1}`}
            </span>
          </div>
        </div>
        {canManage && (
          <Link
            href="/sessions"
            className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
          >
            All sessions
          </Link>
        )}
      </div>

      {!invited && (
        <section className="mt-8">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Competencies being assessed
          </h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {session.session.competencies.map((competency) => {
              const asked = askedCompetencies.has(competency.name);
              return (
                <li
                  key={competency.name}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${
                    asked
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                      : "border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400"
                  }`}
                >
                  {competency.name} · ×{competency.weight}
                  {asked ? " ✓" : ""}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {invited ? (
        <PreInterviewForm
          expiresAt={session.session.invite_expires_at ?? null}
          starting={starting}
          error={startError}
          onSubmit={(profile) => void handleStart(profile)}
        />
      ) : session.completed ? (
        <CompletedPanel
          report={report}
          reportError={reportError}
          downloading={downloading}
          canManage={canManage}
          onDownload={() => void downloadPdf()}
          onRetry={() => void loadReport(sessionId)}
        />
      ) : (
        <>
          <section className="mt-8 rounded-2xl border border-zinc-200 p-6 dark:border-zinc-800">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Question {session.history.length + 1}
              {session.current_competency
                ? ` · ${session.current_competency}`
                : ""}
            </p>
            <p className="mt-3 whitespace-pre-wrap text-lg leading-8 text-zinc-900 dark:text-zinc-50">
              {session.current_question}
            </p>

            <form onSubmit={handleSubmit} className="mt-6">
              <label
                htmlFor="answer"
                className="text-sm font-medium text-zinc-900 dark:text-zinc-100"
              >
                Your answer
              </label>
              <textarea
                id="answer"
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
                rows={6}
                maxLength={10_000}
                required
                placeholder="Answer as you would in a real interview. Concrete examples and trade-offs score best."
                className="mt-2 w-full resize-y rounded-lg border border-zinc-300 bg-white px-3.5 py-3 text-sm leading-6 text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-500 dark:focus:ring-zinc-800"
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-zinc-500">
                  {answer.trim().length} characters · each answer is scored 1–5
                </span>
                <button
                  type="submit"
                  disabled={submitting || !answer.trim()}
                  className="rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  {submitting ? "Evaluating answer…" : "Submit answer"}
                </button>
              </div>
            </form>
          </section>

          {answerError && (
            <p className="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
              {answerError}
            </p>
          )}

          {lastTurn && <TurnFeedback turn={lastTurn} />}

          {session.history.length > 1 && (
            <section className="mt-8">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Earlier answers
              </h2>
              <div className="mt-3 space-y-2">
                {session.history
                  .slice(0, -1)
                  .reverse()
                  .map((turn) => (
                    <TurnHistory key={turn.turn_number} turn={turn} />
                  ))}
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}

function PreInterviewForm({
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
    if (!currentRole.trim()) {
      setLocalError("Tell us your current or most recent role.");
      return;
    }
    let yearsValue: number | null = null;
    if (years.trim() !== "") {
      const parsed = Number(years);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 60) {
        setLocalError("Years of experience must be a whole number between 0 and 60.");
        return;
      }
      yearsValue = parsed;
    }
    if (!consent) {
      setLocalError("Please confirm consent before starting the interview.");
      return;
    }
    onSubmit({
      current_role: currentRole.trim(),
      years_experience: yearsValue,
      key_skills: skills
        .split(",")
        .map((skill) => skill.trim())
        .filter(Boolean)
        .slice(0, 30),
      bio: bio.trim(),
      consent: true,
    });
  }

  return (
    <section className="mt-8 rounded-2xl border border-zinc-200 p-6 dark:border-zinc-800">
      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
        Before you start
      </p>
      <h2 className="mt-2 text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
        Tell us about your background
      </h2>
      <p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
        The interviewer uses this to ask questions that fit your experience. Your
        answers are scored only on what you say in the interview.
      </p>
      {expiryLabel && (
        <p className="mt-2 text-xs text-zinc-500">This invite expires {expiryLabel}.</p>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <div className="grid gap-5 sm:grid-cols-[1.4fr_0.6fr]">
          <label className="block">
            <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              Current or most recent role
            </span>
            <input
              type="text"
              value={currentRole}
              onChange={(event) => setCurrentRole(event.target.value)}
              maxLength={255}
              required
              placeholder="e.g. Backend Engineer"
              className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-500 dark:focus:ring-zinc-800"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              Years of experience
            </span>
            <input
              type="number"
              min={0}
              max={60}
              value={years}
              onChange={(event) => setYears(event.target.value)}
              placeholder="e.g. 5"
              className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-500 dark:focus:ring-zinc-800"
            />
          </label>
        </div>

        <label className="block">
          <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Key skills
          </span>
          <input
            type="text"
            value={skills}
            onChange={(event) => setSkills(event.target.value)}
            placeholder="Python, Postgres, API design, incident response"
            className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-500 dark:focus:ring-zinc-800"
          />
          <span className="mt-1 block text-xs text-zinc-500">
            Comma-separated.
          </span>
        </label>

        <label className="block">
          <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Short bio or CV summary
          </span>
          <textarea
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            rows={5}
            maxLength={5_000}
            placeholder="What you work on, the systems you have built, and what you want to be asked about."
            className="mt-2 w-full resize-y rounded-lg border border-zinc-300 bg-white px-3.5 py-3 text-sm leading-6 text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-500 dark:focus:ring-zinc-800"
          />
        </label>

        <label className="flex items-start gap-3 rounded-lg border border-zinc-200 p-3 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-400">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-400 dark:border-zinc-600"
          />
          <span>
            I consent to this interview being scored and shared with the hiring
            manager. I understand the transcript is stored with the session.
          </span>
        </label>

        {(localError || error) && (
          <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            {localError || error}
          </p>
        )}

        <button
          type="submit"
          disabled={starting}
          className="rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          {starting ? "Preparing your questions…" : "Start the interview"}
        </button>
      </form>
    </section>
  );
}

function TurnFeedback({ turn }: { turn: TurnLog }) {
  return (
    <section className="mt-6 rounded-2xl border border-zinc-200 bg-zinc-50 p-6 dark:border-zinc-800 dark:bg-zinc-900/40">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${scoreClass(turn.score)}`}
        >
          Score {turn.score}/5
        </span>
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-medium ${DECISION_CLASSES[turn.decision]}`}
        >
          {DECISION_LABELS[turn.decision]}
        </span>
        <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
          {turn.competency}
        </span>
        {turn.off_topic && (
          <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-medium text-red-800 dark:bg-red-950 dark:text-red-200">
            Off topic
          </span>
        )}
      </div>

      <p className="mt-4 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
        {turn.why_note}
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            Strengths
          </h3>
          <p className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
            {turn.strengths || "—"}
          </p>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Gaps
          </h3>
          <p className="mt-1 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
            {turn.gaps || "—"}
          </p>
        </div>
      </div>
    </section>
  );
}

function TurnHistory({ turn }: { turn: TurnLog }) {
  return (
    <details className="group rounded-xl border border-zinc-200 dark:border-zinc-800">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm">
        <span className="font-mono text-xs text-zinc-400">
          #{turn.turn_number}
        </span>
        <span className="font-medium text-zinc-800 dark:text-zinc-200">
          {turn.competency}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${scoreClass(turn.score)}`}
        >
          {turn.score}/5
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${DECISION_CLASSES[turn.decision]}`}
        >
          {DECISION_LABELS[turn.decision]}
        </span>
        <span className="ml-auto text-xs text-zinc-400 group-open:hidden">
          Show
        </span>
        <span className="ml-auto hidden text-xs text-zinc-400 group-open:inline">
          Hide
        </span>
      </summary>
      <div className="space-y-3 border-t border-zinc-200 px-4 py-4 text-sm dark:border-zinc-800">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Question
          </h4>
          <p className="mt-1 whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">
            {turn.question}
          </p>
        </div>
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Answer
          </h4>
          <p className="mt-1 whitespace-pre-wrap text-zinc-700 dark:text-zinc-300">
            {turn.answer}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <p className="text-zinc-600 dark:text-zinc-400">
            <span className="font-medium text-emerald-700 dark:text-emerald-400">
              Strengths:{" "}
            </span>
            {turn.strengths || "—"}
          </p>
          <p className="text-zinc-600 dark:text-zinc-400">
            <span className="font-medium text-amber-700 dark:text-amber-400">
              Gaps:{" "}
            </span>
            {turn.gaps || "—"}
          </p>
        </div>
      </div>
    </details>
  );
}

function CompletedPanel({
  report,
  reportError,
  downloading,
  canManage,
  onDownload,
  onRetry,
}: {
  report: InterviewReport | null;
  reportError: string | null;
  downloading: boolean;
  canManage: boolean;
  onDownload: () => void;
  onRetry: () => void;
}) {
  return (
    <>
      <section className="mt-8 rounded-2xl border border-emerald-300 bg-emerald-50 px-6 py-5 dark:border-emerald-900 dark:bg-emerald-950/50">
        <h2 className="text-lg font-semibold text-emerald-900 dark:text-emerald-100">
          Interview complete
        </h2>
        <p className="mt-1 text-sm text-emerald-800 dark:text-emerald-200">
          All questions have been answered. Here is the scored report.
        </p>
      </section>

      {reportError && (
        <div className="mt-6 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <p>Could not build the report: {reportError}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900"
          >
            Retry
          </button>
        </div>
      )}

      {!report && !reportError && (
        <p className="mt-6 text-sm text-zinc-500">
          Building your competency report…
        </p>
      )}

      {report && (
        <>
          <section className="mt-6 rounded-2xl border border-zinc-200 p-6 dark:border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Overall score
                </p>
                <p className="mt-1 text-4xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {report.overall_score.toFixed(1)}
                  <span className="ml-1 text-lg text-zinc-400">/ 5</span>
                </p>
              </div>
              <span
                className={`rounded-full px-3 py-1.5 text-sm font-semibold capitalize ${
                  RECOMMENDATION_CLASSES[report.recommendation] ??
                  "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                }`}
              >
                {report.recommendation.replace("-", " ")}
              </span>
            </div>

            <p className="mt-4 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
              {report.summary}
            </p>

            <div className="mt-6 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
              <table className="min-w-full divide-y divide-zinc-200 text-sm dark:divide-zinc-800">
                <thead className="bg-zinc-50 dark:bg-zinc-900">
                  <tr>
                    {["Competency", "Weight", "Turns", "Average"].map(
                      (heading) => (
                        <th
                          key={heading}
                          className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500"
                        >
                          {heading}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 bg-white dark:divide-zinc-800 dark:bg-zinc-950">
                  {report.competencies.map((row) => (
                    <tr key={row.competency}>
                      <td className="px-4 py-2.5 text-zinc-800 dark:text-zinc-200">
                        {row.competency}
                      </td>
                      <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-400">
                        ×{row.weight}
                      </td>
                      <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-400">
                        {row.turns}
                      </td>
                      <td className="px-4 py-2.5 text-zinc-800 dark:text-zinc-200">
                        {row.average.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Strengths
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                  {report.strengths.length > 0 ? (
                    report.strengths.map((item) => (
                      <li key={item} className="flex gap-2">
                        <span className="text-emerald-600 dark:text-emerald-400">
                          +
                        </span>
                        {item}
                      </li>
                    ))
                  ) : (
                    <li>—</li>
                  )}
                </ul>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  Gaps
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                  {report.gaps.length > 0 ? (
                    report.gaps.map((item) => (
                      <li key={item} className="flex gap-2">
                        <span className="text-amber-600 dark:text-amber-400">
                          −
                        </span>
                        {item}
                      </li>
                    ))
                  ) : (
                    <li>—</li>
                  )}
                </ul>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap gap-3 border-t border-zinc-200 pt-6 dark:border-zinc-800">
              <button
                type="button"
                onClick={onDownload}
                disabled={downloading}
                className="rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                {downloading ? "Preparing PDF…" : "Download PDF report"}
              </button>
              {canManage && (
                <Link
                  href="/interviews/new"
                  className="rounded-lg border border-zinc-300 px-5 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
                >
                  Start another interview
                </Link>
              )}
            </div>
          </section>
        </>
      )}
    </>
  );
}
