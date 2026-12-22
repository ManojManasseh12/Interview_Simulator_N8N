import type { SttControls } from "@/features/voice/hooks/use-stt";

export function VoiceStatusMessage({ voice }: { voice: SttControls }) {
  return (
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
  );
}
