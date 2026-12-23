import type { SttControls } from "@/features/voice/hooks/use-stt";

export function VoiceRecordControls({
  voice,
  submitting,
}: {
  voice: SttControls;
  submitting: boolean;
}) {
  if (!voice.canRecord || voice.consentRequired) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => (voice.recording ? voice.stop() : void voice.start())}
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
  );
}
