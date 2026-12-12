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
            for transcription, so you can review and edit the text. This app
            doesn&apos;t store the audio, but the provider&apos;s own retention
            policy applies. Nothing is submitted until you press Submit answer.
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
        <p role="alert" className="w-full text-sm text-red-700 dark:text-red-300">
          {voice.error}
        </p>
      )}
    </div>
  );
}
