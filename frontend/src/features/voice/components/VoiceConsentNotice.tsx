import type { SttControls } from "@/features/voice/hooks/use-stt";

export function VoiceConsentNotice({ voice }: { voice: SttControls }) {
  if (!voice.consentRequired) return null;

  return (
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
  );
}
