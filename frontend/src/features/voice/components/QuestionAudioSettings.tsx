import type { TtsControls } from "@/features/voice/hooks/use-tts";
import { BUTTON_CLASS } from "./question-audio-classes";
import { QuestionSpeedControl } from "./QuestionSpeedControl";
import { QuestionVoiceSelect } from "./QuestionVoiceSelect";

export function QuestionAudioSettings({
  voice,
  autoRead,
  onAutoReadChange,
}: {
  voice: TtsControls;
  autoRead: boolean;
  onAutoReadChange: (value: boolean) => void;
}) {
  return (
    <div
      id="question-audio-settings"
      role="dialog"
      aria-label="Question audio settings"
      className="absolute right-0 top-full z-30 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-lg dark:border-slate-700 dark:bg-slate-900"
    >
      <QuestionVoiceSelect voice={voice} />

      <div className="mt-3 grid gap-3">
        <QuestionSpeedControl voice={voice} />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={voice.toggleMuted}
            aria-pressed={voice.muted}
            className={BUTTON_CLASS}
          >
            {voice.muted ? "Unmute audio" : "Mute audio"}
          </button>
          <button
            type="button"
            onClick={voice.previewVoice}
            className={BUTTON_CLASS}
          >
            Preview
          </button>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            checked={autoRead}
            onChange={(event) => onAutoReadChange(event.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-400 dark:border-slate-600"
          />
          Read each question automatically
        </label>
      </div>
    </div>
  );
}
