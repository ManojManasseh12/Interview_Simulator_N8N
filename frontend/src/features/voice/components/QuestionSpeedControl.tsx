import type { TtsControls } from "@/features/voice/hooks/use-tts";
import { LABEL_CLASS, SELECT_CLASS } from "./question-audio-classes";

export function QuestionSpeedControl({ voice }: { voice: TtsControls }) {
  return (
    <label className="block">
      <span className={LABEL_CLASS}>Speed</span>
      <select
        value={voice.rate}
        onChange={(event) =>
          voice.setReadingRate(Number(event.target.value))
        }
        aria-label="Question reading speed"
        className={`mt-1 ${SELECT_CLASS}`}
      >
        <option value={0.75}>0.75×</option>
        <option value={0.9}>0.9×</option>
        <option value={1}>1×</option>
        <option value={1.15}>1.15×</option>
        <option value={1.3}>1.3×</option>
        <option value={1.5}>1.5×</option>
      </select>
    </label>
  );
}
