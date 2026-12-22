"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import {
  ApiError,
  api,
  type CandidateProfileInput,
  type Decision,
  type InterviewReport,
  type InterviewSession,
  type TurnLog,
  isEvidence,
} from "@/lib/api";
import { getCompletionPresentation } from "@/lib/interview-completion";
import { useAuth } from "@/components/auth-provider";
import { QuestionToolbar } from "@/components/QuestionToolbar";
import { VoiceAnswerInput } from "@/components/VoiceAnswerInput";
import { Breadcrumb, Eyebrow, SoftBadge, StatusBadge } from "@/components/ui";
import {
  barClass,
  formatScore,
  recommendationClass,
  recommendationLabel,
  scoreClass,
  tickClass,
} from "@/lib/report";
import { getAccessToken } from "@/lib/supabase";
import { VOICE_ENABLED, useVoice } from "@/lib/use-voice";

const DECISION_LABELS: Record<Decision, string> = {
  probe: "Probe",
  advance: "Advance",
  escalate: "Escalate",
  redirect: "Redirect",
};

const DECISION_CLASSES: Record<Decision, string> = {
  probe:
    "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/10 dark:bg-amber-950/40 dark:text-amber-300",
  advance:
    "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10 dark:bg-emerald-950/40 dark:text-emerald-300",
  escalate:
    "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/10 dark:bg-sky-950/40 dark:text-sky-300",
  redirect:
    "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-600/10 dark:bg-slate-800 dark:text-slate-300",
};

const INPUT_CLASS =
  "mt-2 w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-indigo-950";

function friendlyMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status >= 500) return fallback;
    return error.message.replace(/^\d+\s*/, "");
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`shimmer rounded-lg bg-slate-200/80 dark:bg-slate-800/80 ${className}`}
    />
  );
}

function InterviewLoadingSkeleton() {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8"
    >
      <span className="sr-only">Loading interview…</span>
      <div aria-hidden="true">
        <Skeleton className="h-3 w-44" />
        <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-3">
            <Skeleton className="h-2.5 w-24" />
            <Skeleton className="h-8 w-64 max-w-full" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-24 rounded-full" />
            </div>
          </div>
          <Skeleton className="h-9 w-28" />
        </div>
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_290px]">
          <div className="space-y-4">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-2xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-56 w-full rounded-2xl" />
            <Skeleton className="h-32 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    </main>
  );
}

export default function InterviewPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;
  const { role } = useAuth();
  // Default to the candidate-safe UI until the backend has resolved the role.
  const canManage = role === "admin";

  const [session, setSession] = useState<InterviewSession | null>(null);
  const [report, setReport] = useState<InterviewReport | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [failedAnswer, setFailedAnswer] = useState<string | null>(null);
  const [failedSkip, setFailedSkip] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [autoRead, setAutoRead] = useState(false);
  const [maxTurnsRule, setMaxTurnsRule] = useState(10);
  // Captured once when the session loads, so invite-expiry checks never call
  // Date.now() during render.
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const answerRef = useRef("");

  const loadReport = useCallback(async (id: string) => {
    setReportError(null);
    try {
      const token = await getAccessToken();
      setReport(await api.getReport(id, token));
    } catch (err) {
      setReportError(
        friendlyMessage(err, "We couldn't build the report. Please retry."),
      );
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void api
      .health()
      .then((health) => {
        if (!cancelled && health.rules?.max_turns > 0) {
          setMaxTurnsRule(health.rules.max_turns);
        }
      })
      .catch(() => {
        // Keep the default turn budget when /api/health is unavailable.
      });
    return () => {
      cancelled = true;
    };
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
        setLoadedAt(Date.now());
        if (!data.completed) {
          try {
            setAnswer(
              window.localStorage.getItem(
                `interview-draft:${sessionId}:${data.history.length}`,
              ) ?? "",
            );
          } catch {
            setAnswer("");
          }
        }
        if (data.completed && role === "admin") void loadReport(sessionId);
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            friendlyMessage(err, "We couldn't load this interview."),
          );
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [sessionId, loadReport, role]);

  const draftKey =
    session && !session.completed
      ? `interview-draft:${sessionId}:${session.history.length}`
      : "";

  function updateAnswer(value: string) {
    setAnswer(value);
    answerRef.current = value;
    if (!draftKey) return;
    try {
      window.localStorage.setItem(draftKey, value);
    } catch {
      // Private browsing or a full quota: autosave is best-effort.
    }
  }

  const appendTranscript = useCallback(
    (text: string) => {
      const base = answerRef.current.trim();
      updateAnswer(base ? `${base} ${text}` : text);
    },
    // updateAnswer only depends on the current draft key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draftKey],
  );

  const replaceTranscript = useCallback(
    (text: string) => {
      updateAnswer(text);
    },
    // updateAnswer only depends on the current draft key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draftKey],
  );

  const getAnswerDraft = useCallback(() => answerRef.current, []);

  const voice = useVoice({
    sessionId,
    enabled:
      VOICE_ENABLED &&
      Boolean(session) &&
      !session?.completed &&
      session?.session.status !== "invited",
    onTranscript: appendTranscript,
    onStreamTranscript: replaceTranscript,
    getBaseText: getAnswerDraft,
  });

  const currentQuestion = session?.current_question ?? "";
  const { speak: speakQuestion, muted: voiceMuted } = voice;

  // Keep the ref in sync when the draft is loaded or cleared without going
  // through updateAnswer (initial load, successful submit).
  useEffect(() => {
    answerRef.current = answer;
  }, [answer]);

  // Auto-read is opt-in through a click, which also satisfies the browser's
  // user-gesture requirement for speech synthesis.
  useEffect(() => {
    if (!autoRead || !currentQuestion || voiceMuted) return;
    speakQuestion(currentQuestion);
  }, [autoRead, currentQuestion, voiceMuted, speakQuestion]);

  async function submitAnswer(text: string, skip = false) {
    const trimmed = text.trim();
    if (!trimmed || submitting) return;

    setAnswerError(null);
    setFailedAnswer(null);
    setFailedSkip(false);
    voice.cancel();
    voice.stopSpeaking();
    setSubmitting(true);
    try {
      const token = await getAccessToken();
      const result = await api.submitAnswer(sessionId, trimmed, token, skip);
      if (draftKey) {
        try {
          window.localStorage.removeItem(draftKey);
        } catch {
          // Ignored.
        }
      }
      setSession(result.state);
      setAnswer("");
      if (result.completed && canManage) void loadReport(sessionId);
    } catch (err) {
      setFailedAnswer(trimmed);
      setFailedSkip(skip);
      setAnswerError(
        friendlyMessage(
          err,
          "We couldn't evaluate your answer. Please retry.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitAnswer(answer);
  }

  function handleAnswerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void submitAnswer(answer);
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
      setStartError(
        friendlyMessage(err, "We couldn't start the interview. Please retry."),
      );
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
      setAnswerError(
        friendlyMessage(err, "We couldn't prepare the PDF. Please retry."),
      );
    } finally {
      setDownloading(false);
    }
  }

  if (loadError) {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          {loadError}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/sessions"
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Back to sessions
          </Link>
          <Link
            href="/interviews/new"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
          >
            New interview
          </Link>
        </div>
      </main>
    );
  }

  if (!session) {
    return <InterviewLoadingSkeleton />;
  }

  const invited = session.session.status === "invited";
  const endedEarly = session.session.status === "ended_early";
  const inviteExpiry = session.session.invite_expires_at ?? null;
  const inviteExpiryTime = inviteExpiry
    ? new Date(inviteExpiry).getTime()
    : Number.NaN;
  const inviteExpired =
    invited &&
    loadedAt !== null &&
    Number.isFinite(inviteExpiryTime) &&
    inviteExpiryTime <= loadedAt;
  const lastTurn =
    session.history.length > 0
      ? session.history[session.history.length - 1]
      : null;
  const totalTurns = Math.max(
    maxTurnsRule,
    2 * session.session.competencies.length,
  );
  const turnNumber = session.history.length + 1;
  const progress = Math.min(
    100,
    Math.round((session.history.length / totalTurns) * 100),
  );

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8">
      <Breadcrumb
        items={
          canManage
            ? ["Hiring workspace", "Interview session"]
            : ["Candidate portal", "Your interview"]
        }
      />

      <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-400">
            {session.session.session_id}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {session.session.job_title}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <SoftBadge tone="slate">
              <span className="capitalize">{session.session.seniority}</span>
            </SoftBadge>
            <StatusBadge status={session.session.status} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <Link
              href="/sessions"
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              All sessions
            </Link>
          )}
        </div>
      </div>

      {invited ? (
        <div className="mx-auto max-w-3xl">
          <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
            <Eyebrow>Competencies being assessed</Eyebrow>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
              Cuewise tailors the competency list for this role once you submit
              your profile, so the questions can reflect your experience.
            </p>
          </section>
          {inviteExpired ? (
            <ExpiredInvitePanel expiresAt={inviteExpiry} />
          ) : (
            <PreInterviewForm
              expiresAt={inviteExpiry}
              starting={starting}
              error={startError}
              onSubmit={(profile) => void handleStart(profile)}
            />
          )}
        </div>
      ) : session.completed ? (
        canManage ? (
          <CompletedPanel
            report={report}
            reportError={reportError}
            downloading={downloading}
            canManage={canManage}
            status={session.session.status}
            jobDescription={session.session.job_description}
            history={session.history}
            onDownload={() => void downloadPdf()}
            onRetry={() => void loadReport(sessionId)}
          />
        ) : (
          <CandidateCompletePanel endedEarly={endedEarly} />
        )
      ) : (
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_290px]">
          <div>
            <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Turn {turnNumber} of about {totalTurns}
                </span>
                <span className="text-slate-500">
                  {session.history.length} answered
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Interview progress"
                aria-valuemin={0}
                aria-valuemax={totalTurns}
                aria-valuenow={session.history.length}
                aria-valuetext={`${session.history.length} of ${totalTurns} answers complete`}
                className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
              >
                <div
                  aria-hidden="true"
                  className="h-2 rounded-full bg-indigo-600 transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </section>

            {answerError && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                <p>{answerError}</p>
                {failedAnswer && (
                  <button
                    type="button"
                    onClick={() => void submitAnswer(failedAnswer, failedSkip)}
                    disabled={submitting}
                    className="mt-2 rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-red-100 disabled:opacity-60 dark:border-red-800 dark:hover:bg-red-900"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {lastTurn && <TurnFeedback turn={lastTurn} showScores={canManage} />}

            <section className="mt-6 rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm ring-1 ring-indigo-100 dark:border-indigo-900/60 dark:bg-slate-950 dark:ring-indigo-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Eyebrow>
                  Question {turnNumber}
                  {session.current_competency
                    ? ` · ${session.current_competency}`
                    : ""}
                </Eyebrow>
                <QuestionToolbar
                  question={session.current_question}
                  autoRead={autoRead}
                  onAutoReadChange={setAutoRead}
                  voice={voice}
                />
              </div>
              <p className="mt-3 whitespace-pre-wrap text-xl font-medium leading-9 text-slate-900 dark:text-slate-50">
                {session.current_question}
              </p>

              <form onSubmit={handleSubmit} className="mt-6">
                <label
                  htmlFor="answer"
                  className="text-sm font-semibold text-slate-900 dark:text-slate-100"
                >
                  Your answer
                </label>
                <VoiceAnswerInput voice={voice} submitting={submitting} />
                <textarea
                  id="answer"
                  value={answer}
                  onChange={(event) => updateAnswer(event.target.value)}
                  onKeyDown={handleAnswerKeyDown}
                  rows={6}
                  maxLength={10_000}
                  required
                  disabled={submitting}
                  readOnly={voice.recording && voice.streaming}
                  placeholder={
                    submitting
                      ? "Evaluating your answer…"
                      : "Answer as you would in a real interview. Concrete examples and trade-offs score best."
                  }
                  className="mt-2 w-full resize-y rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm leading-6 text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-indigo-950 dark:disabled:bg-slate-900"
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
                    {submitting
                      ? "Evaluating your answer…"
                      : `${answer.trim().length} characters · Ctrl+Enter to submit`}
                    {!submitting &&
                      answer.trim().length > 0 &&
                      answer.trim().length < 40 && (
                        <span className="ml-2 text-amber-700 dark:text-amber-300">
                          Add a little more detail for a stronger answer.
                        </span>
                      )}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void submitAnswer("I don't know", true)}
                      disabled={submitting}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Skip / I don&apos;t know
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || !answer.trim()}
                      className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                    >
                      {submitting ? "Evaluating…" : "Submit answer"}
                    </button>
                  </div>
                </div>
              </form>
            </section>

            {session.history.length > 1 && (
              <section className="mt-8">
                <Eyebrow>Earlier answers</Eyebrow>
                <div className="mt-3 space-y-2">
                  {session.history
                    .slice(0, -1)
                    .reverse()
                    .map((turn) => (
                      <TurnHistory
                        key={turn.turn_number}
                        turn={turn}
                        showScores={canManage}
                      />
                    ))}
                </div>
              </section>
            )}
          </div>

          <InterviewSidebar session={session} canSeeScores={canManage} />
        </div>
      )}
    </main>
  );
}

function InterviewSidebar({
  session,
  canSeeScores,
}: {
  session: InterviewSession;
  canSeeScores: boolean;
}) {
  return (
    <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-950">
        <Eyebrow>Competency checklist</Eyebrow>
        <ul className="mt-3 space-y-3">
          {session.session.competencies.map((competency) => {
            const turns = session.history.filter(
              (entry) => entry.competency === competency.name,
            );
            const evidenceTurns = turns.filter(
              (entry): entry is TurnLog & { score: number } =>
                isEvidence(entry) && entry.score !== undefined,
            );
            const average =
              evidenceTurns.length > 0
                ? evidenceTurns.reduce((sum, entry) => sum + entry.score, 0) /
                  evidenceTurns.length
                : null;
            return (
              <li key={competency.name}>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span
                    className={
                      turns.length > 0
                        ? "font-semibold text-slate-800 dark:text-slate-200"
                        : "text-slate-500 dark:text-slate-400"
                    }
                  >
                    {competency.name}
                  </span>
                  {canSeeScores && average !== null ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${scoreClass(average)}`}
                    >
                      {average.toFixed(1)}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">
                      {turns.length > 0 ? "✓" : "—"}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  weight {competency.weight} · {turns.length} turn
                  {turns.length === 1 ? "" : "s"}
                </p>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 text-xs leading-5 text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
        <Eyebrow>How scoring works</Eyebrow>
        <p className="mt-2">
          Answers are scored 1–5. Strong answers advance to a new competency,
          weak answers get one focused follow-up, and the interviewer covers
          every competency before finishing.
        </p>
      </section>
    </aside>
  );
}

function ExpiredInvitePanel({ expiresAt }: { expiresAt: string | null }) {
  const label = (() => {
    if (!expiresAt) return null;
    const date = new Date(expiresAt);
    return Number.isNaN(date.getTime()) ? null : date.toLocaleString();
  })();

  return (
    <section
      role="alert"
      className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-6 dark:border-amber-900/60 dark:bg-amber-950/40"
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-700 dark:text-amber-400">
        Invitation expired
      </p>
      <h2 className="mt-2 text-xl font-semibold tracking-tight text-amber-950 dark:text-amber-100">
        This invitation can no longer be started
      </h2>
      <p className="mt-2 text-sm leading-6 text-amber-900 dark:text-amber-200">
        {label
          ? `This invite expired on ${label}.`
          : "This invite has expired."}{" "}
        Ask the hiring manager to send a new invitation, or open your sessions
        page if you already started.
      </p>
      <Link
        href="/sessions"
        className="mt-5 inline-block rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-800 dark:bg-transparent dark:text-amber-100 dark:hover:bg-amber-900/50"
      >
        Go to my sessions
      </Link>
    </section>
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
        <p className="mt-2 text-xs text-slate-500">This invite expires {expiryLabel}.</p>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <div className="grid gap-5 sm:grid-cols-[1.4fr_0.6fr]">
          <label className="block">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Current or most recent role
            </span>
            <input
              type="text"
              value={currentRole}
              onChange={(event) => setCurrentRole(event.target.value)}
              maxLength={255}
              required
              placeholder="e.g. Backend Engineer"
              className={INPUT_CLASS}
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Years of experience
            </span>
            <input
              type="number"
              min={0}
              max={60}
              value={years}
              onChange={(event) => setYears(event.target.value)}
              placeholder="e.g. 5"
              className={INPUT_CLASS}
            />
          </label>
        </div>

        <label className="block">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Key skills
          </span>
          <input
            type="text"
            value={skills}
            onChange={(event) => setSkills(event.target.value)}
            placeholder="Python, Postgres, API design, incident response"
            className={INPUT_CLASS}
          />
          <span className="mt-1 block text-xs text-slate-500">
            Comma-separated.
          </span>
        </label>

        <label className="block">
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Short bio or CV summary
          </span>
          <textarea
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            rows={5}
            maxLength={5_000}
            placeholder="What you work on, the systems you have built, and what you want to be asked about."
            className={`${INPUT_CLASS} resize-y leading-6`}
          />
        </label>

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

function TurnFeedback({
  turn,
  showScores,
}: {
  turn: TurnLog;
  showScores: boolean;
}) {
  return (
    <section className="mt-4 rounded-2xl border border-slate-200 bg-sky-50/60 p-5 dark:border-slate-800 dark:bg-sky-950/20">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
          Feedback on your last answer
        </span>
        <SoftBadge tone="slate">{turn.competency}</SoftBadge>
        {turn.skipped && <SoftBadge tone="slate">Skipped</SoftBadge>}
        {turn.no_answer && !turn.skipped && (
          <SoftBadge tone="slate">No usable answer</SoftBadge>
        )}
        {showScores && isEvidence(turn) && turn.score !== undefined && turn.decision && (
          <>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${scoreClass(turn.score)}`}
            >
              Score {turn.score}/5
            </span>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${DECISION_CLASSES[turn.decision]}`}
            >
              {DECISION_LABELS[turn.decision]}
            </span>
            {turn.off_topic && (
              <span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 ring-1 ring-inset ring-red-600/10 dark:bg-red-950/40 dark:text-red-300">
                Off topic
              </span>
            )}
          </>
        )}
      </div>

      {!showScores && (
        <p className="mt-3 text-sm leading-6 text-slate-700 dark:text-slate-300">
          {turn.skipped
            ? "You skipped this question. The interviewer will move on to the next topic."
            : turn.no_answer
              ? "We didn't catch a usable answer, so the interviewer will move on."
              : "Answer recorded. The interviewer will use it to choose the next question."}
        </p>
      )}

      {showScores && isEvidence(turn) && turn.why_note && (
        <p className="mt-3 text-sm leading-6 text-slate-700 dark:text-slate-300">
          {turn.why_note}
        </p>
      )}

      {showScores && isEvidence(turn) && (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">
              Strengths
            </h3>
            <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">
              {turn.strengths || "—"}
            </p>
          </div>
          <div>
            <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-700 dark:text-amber-400">
              Gaps
            </h3>
            <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-400">
              {turn.gaps || "—"}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

function TurnHistory({
  turn,
  showScores,
}: {
  turn: TurnLog;
  showScores: boolean;
}) {
  const questionSnippet =
    turn.question.length > 90
      ? `${turn.question.slice(0, 90).trimEnd()}…`
      : turn.question;
  const answerSnippet =
    turn.answer.length > 90 ? `${turn.answer.slice(0, 90).trimEnd()}…` : turn.answer;

  return (
    <details className="group rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm">
        <span className="font-mono text-xs text-slate-400">
          #{turn.turn_number}
        </span>
        <span className="font-semibold text-slate-800 dark:text-slate-200">
          {turn.competency}
        </span>
        {showScores && isEvidence(turn) && turn.score !== undefined && turn.decision && (
          <>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${scoreClass(turn.score)}`}
            >
              {turn.score}/5
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${DECISION_CLASSES[turn.decision]}`}
            >
              {DECISION_LABELS[turn.decision]}
            </span>
          </>
        )}
        {turn.skipped && <SoftBadge tone="slate">Skipped</SoftBadge>}
        {turn.no_answer && !turn.skipped && (
          <SoftBadge tone="slate">No usable answer</SoftBadge>
        )}
        <span className="ml-auto text-xs text-slate-400 group-open:hidden">
          Show
        </span>
        <span className="ml-auto hidden text-xs text-slate-400 group-open:inline">
          Hide
        </span>
        <span className="basis-full truncate pl-7 text-xs text-slate-500">
          Q: {questionSnippet} · A: {answerSnippet}
        </span>
      </summary>
      <div className="space-y-3 border-t border-slate-200 px-4 py-4 text-sm dark:border-slate-800">
        <div>
          <h4 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            Question
          </h4>
          <p className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
            {turn.question}
          </p>
        </div>
        <div>
          <h4 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            Answer
          </h4>
          <p className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
            {turn.answer}
          </p>
        </div>
        {showScores && isEvidence(turn) && (
          <div className="grid gap-3 sm:grid-cols-2">
            <p className="text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                Strengths:{" "}
              </span>
              {turn.strengths || "—"}
            </p>
            <p className="text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                Gaps:{" "}
              </span>
              {turn.gaps || "—"}
            </p>
          </div>
        )}
      </div>
    </details>
  );
}

function CandidateCompletePanel({ endedEarly }: { endedEarly: boolean }) {
  const tone = endedEarly
    ? {
        container:
          "border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/40",
        icon: "bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300",
        heading: "text-amber-900 dark:text-amber-100",
        body: "text-amber-800 dark:text-amber-200",
      }
    : {
        container:
          "border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/40",
        icon:
          "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300",
        heading: "text-emerald-900 dark:text-emerald-100",
        body: "text-emerald-800 dark:text-emerald-200",
      };

  return (
    <section
      className={`mx-auto mt-8 max-w-3xl rounded-2xl border px-6 py-8 text-center ${tone.container}`}
    >
      <span className={`mx-auto flex h-12 w-12 items-center justify-center rounded-full ${tone.icon}`}>
        <svg
          viewBox="0 0 20 20"
          className="h-6 w-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {endedEarly ? (
            <>
              <circle cx="10" cy="10" r="7.5" />
              <path d="M10 6v4m0 3h.01" />
            </>
          ) : (
            <path d="m4.5 10.5 3.5 3.5 7.5-8" />
          )}
        </svg>
      </span>
      <h2 className={`mt-4 text-xl font-semibold tracking-tight ${tone.heading}`}>
        {endedEarly ? "Interview ended early" : "Interview complete"}
      </h2>
      <p className={`mx-auto mt-2 max-w-lg text-sm leading-6 ${tone.body}`}>
        Thanks for your time. Your answers have been saved and the hiring team
        will review them. Scores and decisions are shown to the reviewer, not in
        candidate mode.
      </p>
      <Link
        href="/sessions"
        className="mt-6 inline-block rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
      >
        Back to sessions
      </Link>
    </section>
  );
}

function ScoreBars({ report }: { report: InterviewReport }) {
  const evidence = new Map(
    report.evidence.map((item) => [item.competency, item]),
  );

  return (
    <div className="mt-5 space-y-4">
      {report.competencies.map((score) => {
        const quote = evidence.get(score.competency);
        return (
          <div key={score.competency}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {score.competency}
                <span className="ml-2 text-xs font-normal text-slate-500">
                  weight {score.weight}
                </span>
              </span>
              <span className={`text-xs font-semibold ${tickClass(score.average)}`}>
                {formatScore(score.average)}/5 · {score.turns} turn
                {score.turns === 1 ? "" : "s"}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className={`h-2 rounded-full ${barClass(score.average)}`}
                style={{ width: `${(score.average / 5) * 100}%` }}
              />
            </div>
            <div
              aria-hidden="true"
              className="mt-1 flex justify-between px-0.5 text-[10px] font-semibold"
            >
              {[1, 2, 3, 4, 5].map((tick) => (
                <span
                  key={tick}
                  className={`${tickClass(tick)} ${
                    tick <= score.average ? "" : "opacity-25"
                  }`}
                >
                  {tick}
                </span>
              ))}
            </div>
            {quote && (
              <blockquote className="mt-2 border-l-2 border-indigo-200 pl-3 text-xs leading-5 text-slate-500 dark:border-indigo-900 dark:text-slate-400">
                “{quote.quote}”
                <span className="ml-1 text-slate-400">
                  — turn {quote.turn_number}
                </span>
              </blockquote>
            )}
          </div>
        );
      })}

      {report.not_assessed.map((name) => (
        <div key={name} className="text-slate-400 dark:text-slate-500">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium">{name}</span>
            <span className="text-xs">Not assessed</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full border border-dashed border-slate-300 dark:border-slate-700" />
        </div>
      ))}
      {report.skipped_competencies.map((name) => (
        <div key={name} className="text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium">{name}</span>
            <span className="text-xs">Skipped</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full border border-dashed border-slate-300 dark:border-slate-700" />
        </div>
      ))}
      {report.no_usable_answer_competencies.map((name) => (
        <div key={name} className="text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium">{name}</span>
            <span className="text-xs">No usable answer</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full border border-dashed border-slate-300 dark:border-slate-700" />
        </div>
      ))}
    </div>
  );
}

function CompletedPanel({
  report,
  reportError,
  downloading,
  canManage,
  status,
  jobDescription,
  history,
  onDownload,
  onRetry,
}: {
  report: InterviewReport | null;
  reportError: string | null;
  downloading: boolean;
  canManage: boolean;
  status: string;
  jobDescription: string;
  history: TurnLog[];
  onDownload: () => void;
  onRetry: () => void;
}) {
  const [tab, setTab] = useState<"report" | "transcript">("report");
  const endedEarly = status === "ended_early";
  const inconclusive = Boolean(
    report &&
      (report.overall_score === null ||
        report.recommendation === "inconclusive"),
  );
  const presentation = getCompletionPresentation({
    report,
    reportError,
    endedEarly,
  });
  const toneClasses = {
    amber: {
      container:
        "border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/40",
      eyebrow: "text-amber-700 dark:text-amber-400",
      heading: "text-amber-900 dark:text-amber-100",
      description: "text-amber-800 dark:text-amber-200",
    },
    green: {
      container:
        "border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/40",
      eyebrow: "text-emerald-700 dark:text-emerald-400",
      heading: "text-emerald-900 dark:text-emerald-100",
      description: "text-emerald-800 dark:text-emerald-200",
    },
    red: {
      container:
        "border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40",
      eyebrow: "text-red-700 dark:text-red-400",
      heading: "text-red-900 dark:text-red-100",
      description: "text-red-800 dark:text-red-200",
    },
    slate: {
      container:
        "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60",
      eyebrow: "text-slate-600 dark:text-slate-400",
      heading: "text-slate-900 dark:text-slate-100",
      description: "text-slate-700 dark:text-slate-300",
    },
  }[presentation.tone];

  return (
    <>
      <section
        role="status"
        aria-live="polite"
        className={`mt-6 rounded-2xl border px-6 py-5 ${
          toneClasses.container
        }`}
      >
        <p className={`text-[10px] font-semibold uppercase tracking-[0.2em] ${toneClasses.eyebrow}`}>
          {presentation.eyebrow}
        </p>
        <h2 className={`mt-1 text-xl font-semibold tracking-tight ${toneClasses.heading}`}>
          {presentation.heading}
        </h2>
        <p className={`mt-1 text-sm ${toneClasses.description}`}>
          {presentation.description}
        </p>
      </section>

      {reportError && (
        <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          <p>{reportError}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900"
          >
            Retry
          </button>
        </div>
      )}

      {!report && !reportError && (
        <section
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-950"
        >
          <span className="sr-only">Building your competency report…</span>
          <div aria-hidden="true">
            <div className="flex flex-wrap items-center gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
              <div className="space-y-2">
                <Skeleton className="h-2.5 w-24" />
                <Skeleton className="h-10 w-28" />
              </div>
              <Skeleton className="h-8 w-28 rounded-full" />
            </div>
            <div className="mt-5 space-y-4">
              {[0, 1, 2].map((row) => (
                <div key={row} className="space-y-2">
                  <div className="flex items-center justify-between gap-4">
                    <Skeleton className="h-4 w-40 max-w-[60%]" />
                    <Skeleton className="h-4 w-10" />
                  </div>
                  <Skeleton className="h-2 w-full rounded-full" />
                </div>
              ))}
            </div>
            <Skeleton className="mt-6 h-3 w-64 max-w-full" />
          </div>
        </section>
      )}

      {report && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <Eyebrow>Overall score</Eyebrow>
                <p
                  className={`mt-1 text-4xl font-semibold tracking-tight ${
                    inconclusive
                      ? "text-slate-400 dark:text-slate-500"
                      : "text-slate-900 dark:text-white"
                  }`}
                >
                  {report.overall_score === null
                    ? "—"
                    : formatScore(report.overall_score)}
                  {report.overall_score !== null && (
                    <span
                      className={`ml-1 text-lg ${
                        inconclusive
                          ? "text-slate-300 dark:text-slate-600"
                          : "text-slate-400"
                      }`}
                    >
                      / 5
                    </span>
                  )}
                </p>
              </div>
              <span
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${recommendationClass(
                  report.recommendation,
                )}`}
              >
                {recommendationLabel(report.recommendation)}
              </span>
            </div>
            <div className="flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-900">
              {(["report", "transcript"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTab(value)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-colors ${
                    tab === value
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "text-slate-600 hover:bg-white dark:text-slate-400 dark:hover:bg-slate-800"
                  }`}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>

          {tab === "report" ? (
            <>
              <p className="mt-4 text-xs text-slate-500">
                {report.assessed_count} of {report.competency_count} competencies
                assessed
                {report.not_assessed.length > 0
                  ? ` · not assessed: ${report.not_assessed.join(", ")}`
                  : ""}
                {report.skipped_competencies.length > 0
                  ? ` · skipped: ${report.skipped_competencies.join(", ")}`
                  : ""}
                {report.no_usable_answer_competencies.length > 0
                  ? ` · no usable answer: ${report.no_usable_answer_competencies.join(", ")}`
                  : ""}
                {report.model && report.overall_score !== null
                  ? ` · scored with ${report.model}`
                  : ""}
              </p>

              <ScoreBars report={report} />

              <p className="mt-6 text-sm leading-6 text-slate-700 dark:text-slate-300">
                {report.summary}
              </p>

              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                <div>
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-400">
                    Strengths
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-sm leading-6 text-slate-600 dark:text-slate-400">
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
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-700 dark:text-amber-400">
                    Gaps
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-sm leading-6 text-slate-600 dark:text-slate-400">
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

              <div className="mt-8 flex flex-wrap gap-3 border-t border-slate-200 pt-6 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onDownload}
                  disabled={downloading}
                  className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 dark:disabled:bg-slate-800"
                >
                  {downloading ? "Preparing PDF…" : "Download PDF report"}
                </button>
                {/* {canManage && (
                  <>
                    <Link
                      href={`/interviews/new?${new URLSearchParams({
                        job_title: report.job_title,
                        job_description: jobDescription,
                        seniority: report.seniority,
                      }).toString()}`}
                      className="rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Invite again
                    </Link>
                    <Link
                      href="/interviews/new"
                      className="rounded-lg px-3 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    >
                      Start another interview
                    </Link>
                  </>
                )} */}
              </div>
            </>
          ) : (
            <div className="mt-5 space-y-2">
              {history.length > 0 ? (
                history.map((turn) => (
                  <TurnHistory
                    key={turn.turn_number}
                    turn={turn}
                    showScores
                  />
                ))
              ) : (
                <p className="text-sm text-slate-500">No transcript recorded.</p>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
