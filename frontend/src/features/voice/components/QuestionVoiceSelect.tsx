import type { TtsControls } from "@/features/voice/hooks/use-tts";
import { LABEL_CLASS, SELECT_CLASS } from "./question-audio-classes";

export function QuestionVoiceSelect({ voice }: { voice: TtsControls }) {
  const selectedVoice = voice.voices.find(
    (option) => option.voiceURI === voice.selectedVoiceURI,
  );

  return (
    <>
      <p className={LABEL_CLASS}>Voice</p>
      <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-200">
        {selectedVoice
          ? `${selectedVoice.name} — ${selectedVoice.lang}`
          : "Default voice"}
      </p>
      {voice.voices.length > 1 ? (
        <select
          value={voice.selectedVoiceURI}
          onChange={(event) => voice.setSelectedVoice(event.target.value)}
          aria-label="Question reading voice"
          title="Voices are provided by your browser and operating system"
          className={`mt-2 ${SELECT_CLASS}`}
        >
          <option value="">Default voice</option>
          {voice.voices.map((option) => (
            <option key={option.voiceURI} value={option.voiceURI}>
              {option.name} — {option.lang}
            </option>
          ))}
        </select>
      ) : (
        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          {voice.voicesReady
            ? "No other system voices are available."
            : "Loading system voices…"}
        </p>
      )}
    </>
  );
}
