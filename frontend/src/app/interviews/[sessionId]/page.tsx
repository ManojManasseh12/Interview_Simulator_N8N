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
} from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { getAccessToken } from "@/lib/supabase";
import { VOICE_ENABLED, useVoice } from "@/lib/use-voice";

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
  "strong-hire": "bg-emerald-600 text-white",
  hire: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  maybe: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
  "no-hire": "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  inconclusive:
    "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200",
};

const RECOMMENDATION_LABELS: Record<string, string> = {
  "strong-hire": "Strong hire",
  hire: "Hire",
  maybe: "Maybe",
  "no-hire": "No hire",
  inconclusive: "Inconclusive",
};

function recommendationLabel(value: string): string {
  return RECOMMENDATION_LABELS[value] ?? value.replace("-", " ");
}

function scoreClass(score: number): string {
  if (score >= 4) {
    return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
  }
  if (score === 3) {
    return "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200";
  }
  return "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200";
}

function barClass(score: number): string {
  if (score >= 4) return "bg-emerald-500";
  if (score === 3) return "bg-amber-500";
  return "bg-red-500";
}

function friendlyMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status >= 500) return fallback;
    return error.message.replace(/^\d+\s*/, "");
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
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
  const [failedAnswer, setFailedAnswer] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [reviewerView, setReviewerView] = useState(true);
  const [autoRead, setAutoRead] = useState(false);
  const answerRef = useRef("");

  const canSeeScores = canManage && reviewerView;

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

    async function load() {
      setLoadError(null);
      try {
        const token = await getAccessToken();
        const data = await api.getSession(sessionId, token);
        if (cancelled) return;
        setSession(data);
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
        if (data.completed && role !== "candidate") void loadReport(sessionId);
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

  async function submitAnswer(text: string) {
    const trimmed = text.trim();
    if (!trimmed || submitting) return;

    setAnswerError(null);
    setFailedAnswer(null);
    voice.cancel();
    voice.stopSpeaking();
    setSubmitting(true);
    try {
      const token = await getAccessToken();
      const result = await api.submitAnswer(sessionId, trimmed, token);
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
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <p className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          {loadError}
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
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-500"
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
  const endedEarly = session.session.status === "ended_early";
  const lastTurn =
    session.history.length > 0
      ? session.history[session.history.length - 1]
      : null;
  const totalTurns = Math.max(10, 2 * session.session.competencies.length);
  const turnNumber = session.history.length + 1;
  const progress = Math.min(
    100,
    Math.round((session.history.length / totalTurns) * 100),
  );

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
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
                  ? endedEarly
                    ? "Ended early"
                    : "Completed"
                  : `Turn ${turnNumber} of about ${totalTurns}`}
            </span>
            {!invited && (
              <span
                className={`rounded-full px-2.5 py-1 font-medium ${
                  canSeeScores
                    ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200"
                    : "bg-zinc-100 text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400"
                }`}
              >
                {canSeeScores ? "Reviewer mode" : "Candidate mode"}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && !invited && (
            <button
              type="button"
              onClick={() => setReviewerView((value) => !value)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              {reviewerView ? "Preview candidate view" : "Switch to reviewer"}
            </button>
          )}
          {canManage && (
            <Link
              href="/sessions"
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              All sessions
            </Link>
          )}
        </div>
      </div>

      {invited ? (
        <div className="mx-auto max-w-3xl">
          <section className="mt-8 rounded-2xl border border-zinc-200 p-6 dark:border-zinc-800">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Competencies being assessed
            </h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {session.session.competencies.map((competency) => (
                <li
                  key={competency.name}
                  className="rounded-full border border-zinc-300 px-3 py-1 text-xs font-medium text-zinc-600 dark:border-zinc-700 dark:text-zinc-400"
                >
                  {competency.name} · weight {competency.weight}
                </li>
              ))}
            </ul>
          </section>
          <PreInterviewForm
            expiresAt={session.session.invite_expires_at ?? null}
            starting={starting}
            error={startError}
            onSubmit={(profile) => void handleStart(profile)}
          />
        </div>
      ) : session.completed ? (
        canManage ? (
          <CompletedPanel
            report={report}
            reportError={reportError}
            downloading={downloading}
            canManage={canManage}
            status={session.session.status}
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
            <section className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  Turn {turnNumber} of about {totalTurns}
                </span>
                <span className="text-zinc-500">
                  {session.history.length} answered
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                <div
                  className="h-2 rounded-full bg-emerald-500 transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </section>

            {answerError && (
              <div className="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
                <p>{answerError}</p>
                {failedAnswer && (
                  <button
                    type="button"
                    onClick={() => void submitAnswer(failedAnswer)}
                    disabled={submitting}
                    className="mt-2 rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-red-100 disabled:opacity-60 dark:border-red-800 dark:hover:bg-red-900"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {lastTurn && <TurnFeedback turn={lastTurn} showScores={canSeeScores} />}

            <section className="mt-6 rounded-2xl border border-zinc-200 p-6 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Question {turnNumber}
                  {session.current_competency
                    ? ` · ${session.current_competency}`
                    : ""}
                </p>
                {voice.ttsSupported && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        voice.speaking
                          ? voice.stopSpeaking()
                          : voice.speak(session.current_question)
                      }
                      aria-label={
                        voice.speaking
                          ? "Stop reading the question aloud"
                          : "Read the question aloud"
                      }
                      className="rounded-md border border-zinc-300 px-3 py-1.5 font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
                    >
                      {voice.speaking ? "Stop reading" : "Read question"}
                    </button>
                    <button
                      type="button"
                      onClick={voice.toggleMuted}
                      aria-pressed={voice.muted}
                      aria-label={voice.muted ? "Unmute question audio" : "Mute question audio"}
                      className="rounded-md border border-zinc-300 px-3 py-1.5 font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
                    >
                      {voice.muted ? "Unmute" : "Mute"}
                    </button>
                    <label className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                      Speed
                      <select
                        value={voice.rate}
                        onChange={(event) =>
                          voice.setReadingRate(Number(event.target.value))
                        }
                        aria-label="Question reading speed"
                        className="rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-700 outline-none transition-colors focus:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
                      >
                        <option value={0.75}>0.75×</option>
                        <option value={0.9}>0.9×</option>
                        <option value={1}>1×</option>
                        <option value={1.15}>1.15×</option>
                        <option value={1.3}>1.3×</option>
                        <option value={1.5}>1.5×</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                      Voice
                      <select
                        value={voice.selectedVoiceURI}
                        onChange={(event) =>
                          voice.setSelectedVoice(event.target.value)
                        }
                        aria-label="Question reading voice"
                        title="Voices are provided by your browser and operating system"
                        className="max-w-[18rem] rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs text-zinc-700 outline-none transition-colors focus:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
                      >
                        <option value="">Default voice</option>
                        {voice.voices.map((option) => (
                          <option key={option.voiceURI} value={option.voiceURI}>
                            {option.name} — {option.lang}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={voice.previewVoice}
                      className="rounded-md border border-zinc-300 px-3 py-1.5 font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
                    >
                      Preview
                    </button>
                    <span className="text-zinc-500 dark:text-zinc-500">
                      {voice.voices.length > 0
                        ? `${voice.voices.length} voices`
                        : "Loading voices…"}
                    </span>
                    <label className="flex cursor-pointer items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                      <input
                        type="checkbox"
                        checked={autoRead}
                        onChange={(event) => setAutoRead(event.target.checked)}
                        className="h-3.5 w-3.5 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-400 dark:border-zinc-600"
                      />
                      Auto-read
                    </label>
                  </div>
                )}
              </div>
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
                {(voice.canRecord ||
                  voice.error ||
                  voice.consentRequired) && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {voice.canRecord && !voice.consentRequired && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            voice.recording ? voice.stop() : void voice.start()
                          }
                          disabled={submitting || voice.busy}
                          aria-pressed={voice.recording}
                          className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
                        >
                          {voice.recording
                            ? voice.streaming
                              ? "Stop and use transcript"
                              : "Stop recording"
                            : voice.transcribing
                              ? voice.streaming
                                ? "Finishing transcript…"
                                : "Transcribing…"
                              : "Answer with microphone"}
                        </button>
                        {voice.recording && (
                          <button
                            type="button"
                            onClick={voice.cancel}
                            disabled={submitting}
                            className="rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
                          >
                            Cancel recording
                          </button>
                        )}
                      </>
                    )}
                    <span
                      aria-live="polite"
                      className="text-xs text-zinc-500 dark:text-zinc-400"
                    >
                      {voice.status === "listening" &&
                        (voice.streaming
                          ? `Live listening. Speech is added to your answer; stop when done (up to ${Math.max(
                              1,
                              Math.round(voice.streamMaxSeconds / 60),
                            )} min). Editing unlocks when you stop.`
                          : "Listening. Stop to review your answer.")}
                      {voice.status === "transcribing" &&
                        (voice.streaming
                          ? "Finishing the transcript…"
                          : "Transcribing your recording…")}
                      {voice.status === "review" &&
                        "Transcript added below. Review or edit it before submitting."}
                    </span>
                    {voice.consentRequired && (
                      <div className="w-full rounded-lg border border-zinc-300 bg-zinc-50 p-3 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                        <p className="font-medium text-zinc-900 dark:text-zinc-100">
                          Before using the microphone
                        </p>
                        <p className="mt-1 leading-5">
                          Your speech is sent to{" "}
                          <span className="font-medium text-zinc-900 dark:text-zinc-100">
                            {voice.audioDestination ?? "a transcription provider"}
                          </span>{" "}
                          for transcription, so you can review and edit the text.
                          This app doesn&apos;t store the audio, but the
                          provider&apos;s own retention policy applies. Nothing is
                          submitted until you press Submit answer.
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void voice.grantConsentAndStart()}
                            className="rounded-md bg-emerald-600 px-3 py-1.5 font-medium text-white transition-colors hover:bg-emerald-500"
                          >
                            Allow microphone
                          </button>
                          <button
                            type="button"
                            onClick={voice.dismissConsent}
                            className="rounded-md border border-zinc-300 px-3 py-1.5 font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            Not now
                          </button>
                        </div>
                      </div>
                    )}
                    {voice.liveTranscript && !voice.streaming && (
                      <p className="w-full text-sm text-zinc-600 dark:text-zinc-400">
                        {voice.liveTranscript}
                      </p>
                    )}
                    {voice.error && (
                      <p
                        role="alert"
                        className="w-full text-sm text-red-700 dark:text-red-300"
                      >
                        {voice.error}
                      </p>
                    )}
                  </div>
                )}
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
                  className="mt-2 w-full resize-y rounded-lg border border-zinc-300 bg-white px-3.5 py-3 text-sm leading-6 text-zinc-900 outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 disabled:bg-zinc-50 disabled:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-500 dark:focus:ring-zinc-800 dark:disabled:bg-zinc-900"
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-zinc-500">
                    {submitting
                      ? "Evaluating your answer…"
                      : `${answer.trim().length} characters · Ctrl+Enter to submit`}
                    {!submitting &&
                      answer.trim().length > 0 &&
                      answer.trim().length < 40 && (
                        <span className="ml-2 text-amber-600 dark:text-amber-400">
                          Add a little more detail for a better score.
                        </span>
                      )}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void submitAnswer("I don't know")}
                      disabled={submitting}
                      className="rounded-lg border border-zinc-300 px-4 py-2.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
                    >
                      Skip / I don&apos;t know
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || !answer.trim()}
                      className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
                    >
                      {submitting ? "Evaluating…" : "Submit answer"}
                    </button>
                  </div>
                </div>
              </form>
            </section>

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
                      <TurnHistory
                        key={turn.turn_number}
                        turn={turn}
                        showScores={canSeeScores}
                      />
                    ))}
                </div>
              </section>
            )}
          </div>

          <InterviewSidebar session={session} canSeeScores={canSeeScores} />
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
      <section className="rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Competency checklist
        </h2>
        <ul className="mt-3 space-y-3">
          {session.session.competencies.map((competency) => {
            const turns = session.history.filter(
              (entry) => entry.competency === competency.name,
            );
            const average =
              turns.length > 0
                ? turns.reduce((sum, entry) => sum + entry.score, 0) /
                  turns.length
                : null;
            return (
              <li key={competency.name}>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span
                    className={
                      turns.length > 0
                        ? "font-medium text-zinc-800 dark:text-zinc-200"
                        : "text-zinc-500 dark:text-zinc-400"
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
                    <span className="text-xs text-zinc-400">
                      {turns.length > 0 ? "✓" : "—"}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-zinc-500">
                  weight {competency.weight} · {turns.length} turn
                  {turns.length === 1 ? "" : "s"}
                </p>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="rounded-2xl border border-zinc-200 p-5 text-xs leading-5 text-zinc-500 dark:border-zinc-800">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          How scoring works
        </h2>
        <p className="mt-2">
          Answers are scored 1–5. Strong answers advance to a new competency,
          weak answers get one focused follow-up, and the interviewer covers
          every competency before finishing.
        </p>
      </section>
    </aside>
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
          className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:disabled:bg-zinc-800"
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
    <section className="mt-4 rounded-2xl border border-zinc-200 bg-zinc-50 p-5 dark:border-zinc-800 dark:bg-zinc-900/40">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Feedback on your last answer
        </span>
        <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
          {turn.competency}
        </span>
        {showScores && (
          <>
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
            {turn.no_answer && (
              <span className="rounded-full bg-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                No answer
              </span>
            )}
            {turn.off_topic && (
              <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-medium text-red-800 dark:bg-red-950 dark:text-red-200">
                Off topic
              </span>
            )}
          </>
        )}
      </div>

      <p className="mt-3 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
        {turn.why_note}
      </p>

      <div className="mt-3 grid gap-4 sm:grid-cols-2">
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
    <details className="group rounded-xl border border-zinc-200 dark:border-zinc-800">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm">
        <span className="font-mono text-xs text-zinc-400">
          #{turn.turn_number}
        </span>
        <span className="font-medium text-zinc-800 dark:text-zinc-200">
          {turn.competency}
        </span>
        {showScores && (
          <>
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
          </>
        )}
        {turn.no_answer && (
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500 dark:bg-zinc-900">
            No answer
          </span>
        )}
        <span className="ml-auto text-xs text-zinc-400 group-open:hidden">
          Show
        </span>
        <span className="ml-auto hidden text-xs text-zinc-400 group-open:inline">
          Hide
        </span>
        <span className="basis-full truncate pl-7 text-xs text-zinc-500">
          Q: {questionSnippet} · A: {answerSnippet}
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

function CandidateCompletePanel({ endedEarly }: { endedEarly: boolean }) {
  return (
    <section className="mx-auto mt-8 max-w-3xl rounded-2xl border border-emerald-300 bg-emerald-50 px-6 py-6 dark:border-emerald-900 dark:bg-emerald-950/50">
      <h2 className="text-lg font-semibold text-emerald-900 dark:text-emerald-100">
        {endedEarly ? "Interview ended early" : "Interview complete"}
      </h2>
      <p className="mt-2 text-sm leading-6 text-emerald-800 dark:text-emerald-200">
        Thanks for your time. Your answers have been saved and the hiring team
        will review them. Scores and decisions are shown to the reviewer, not in
        candidate mode.
      </p>
      <Link
        href="/sessions"
        className="mt-5 inline-block rounded-lg border border-emerald-300 px-4 py-2 text-sm font-medium text-emerald-900 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:text-emerald-100 dark:hover:bg-emerald-900"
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
              <span className="font-medium text-zinc-800 dark:text-zinc-200">
                {score.competency}
                <span className="ml-2 text-xs font-normal text-zinc-500">
                  weight {score.weight}
                </span>
              </span>
              <span className="text-xs text-zinc-500">
                {score.average.toFixed(1)}/5 · {score.turns} turn
                {score.turns === 1 ? "" : "s"}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
              <div
                className={`h-2 rounded-full ${barClass(score.average)}`}
                style={{ width: `${(score.average / 5) * 100}%` }}
              />
            </div>
            {quote && (
              <blockquote className="mt-2 border-l-2 border-zinc-200 pl-3 text-xs leading-5 text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
                “{quote.quote}”
                <span className="ml-1 text-zinc-400">
                  — turn {quote.turn_number}
                </span>
              </blockquote>
            )}
          </div>
        );
      })}

      {report.not_assessed.map((name) => (
        <div key={name} className="text-zinc-400 dark:text-zinc-500">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium">{name}</span>
            <span className="text-xs">Not assessed</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full border border-dashed border-zinc-300 dark:border-zinc-700" />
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
  history,
  onDownload,
  onRetry,
}: {
  report: InterviewReport | null;
  reportError: string | null;
  downloading: boolean;
  canManage: boolean;
  status: string;
  history: TurnLog[];
  onDownload: () => void;
  onRetry: () => void;
}) {
  const [tab, setTab] = useState<"report" | "transcript">("report");
  const endedEarly = status === "ended_early";

  return (
    <>
      <section
        className={`mt-8 rounded-2xl border px-6 py-5 ${
          endedEarly
            ? "border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40"
            : "border-emerald-300 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/50"
        }`}
      >
        <h2
          className={`text-lg font-semibold ${
            endedEarly
              ? "text-amber-900 dark:text-amber-100"
              : "text-emerald-900 dark:text-emerald-100"
          }`}
        >
          {endedEarly ? "Interview ended early" : "Interview complete"}
        </h2>
        <p
          className={`mt-1 text-sm ${
            endedEarly
              ? "text-amber-800 dark:text-amber-200"
              : "text-emerald-800 dark:text-emerald-200"
          }`}
        >
          {endedEarly
            ? "The candidate gave no substantive answers, so the evidence is incomplete."
            : report && report.not_assessed.length > 0
              ? `${report.assessed_count} of ${report.competency_count} competencies were assessed. Uncovered areas are marked “Not assessed”.`
              : "All competencies were assessed. Here is the scored report."}
        </p>
      </section>

      {reportError && (
        <div className="mt-6 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <p>{reportError}</p>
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
        <section className="mt-6 rounded-2xl border border-zinc-200 p-6 dark:border-zinc-800">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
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
                className={`rounded-full px-3 py-1.5 text-sm font-semibold ${
                  RECOMMENDATION_CLASSES[report.recommendation] ??
                  "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                }`}
              >
                {recommendationLabel(report.recommendation)}
              </span>
            </div>
            <div className="flex gap-2 rounded-lg border border-zinc-200 p-1 dark:border-zinc-800">
              {(["report", "transcript"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTab(value)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                    tab === value
                      ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                      : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                  }`}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>

          {tab === "report" ? (
            <>
              <p className="mt-3 text-xs text-zinc-500">
                {report.assessed_count} of {report.competency_count} competencies
                assessed
                {report.not_assessed.length > 0
                  ? ` · not assessed: ${report.not_assessed.join(", ")}`
                  : ""}
                {report.model ? ` · scored with ${report.model}` : ""}
              </p>

              <ScoreBars report={report} />

              <p className="mt-6 text-sm leading-6 text-zinc-700 dark:text-zinc-300">
                {report.summary}
              </p>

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
                  className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:disabled:bg-zinc-800"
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
                <p className="text-sm text-zinc-500">No transcript recorded.</p>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
