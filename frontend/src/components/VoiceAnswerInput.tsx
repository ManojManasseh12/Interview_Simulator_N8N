"use client";

import type { SttControls } from "@/lib/use-stt";

interface VoiceAnswerInputProps {
  voice: SttControls;
  submitting: boolean;
}

/** Microphone controls, consent notice, live transcript, and errors. */
export function VoiceAnswerInput({ voice, submitting }: VoiceAnswerInputProps) {
  const visible =
    voice.canRecord || Boolean(voice.error) || voice.consentRequired;
  if (!visible) return null;

  return (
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
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              voice.recording
                ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-900/50"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            }`}
          >
            {voice.recording && (
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
            )}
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
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel recording
            </button>
          )}
        </>
      )}
      <span
        aria-live="polite"
        className="text-xs text-slate-500 dark:text-slate-400"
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
        <div className="w-full rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300">
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            Before using the microphone
          </p>
          <p className="mt-1 leading-5">
            Your speech is sent to{" "}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {voice.audioDestination ?? "a transcription provider"}
            </span>{" "}
            for transcription, so you can review and edit the text. This app
            doesn&apos;t store the audio, but the provider&apos;s own retention
            policy applies. Nothing is submitted until you press Submit answer.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void voice.grantConsentAndStart()}
              className="rounded-lg bg-slate-900 px-3.5 py-2 font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
            >
              Allow microphone
            </button>
            <button
              type="button"
              onClick={voice.dismissConsent}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Not now
            </button>
          </div>
        </div>
      )}
      {voice.liveTranscript && !voice.streaming && (
        <p className="w-full text-sm text-slate-600 dark:text-slate-400">
          {voice.liveTranscript}
        </p>
      )}
      {voice.error && (
        <p role="alert" className="w-full text-sm text-red-700 dark:text-red-300">
          {voice.error}
        </p>
      )}
    </div>
  );
}
