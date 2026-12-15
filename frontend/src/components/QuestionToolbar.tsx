"use client";

import type { TtsControls } from "@/lib/use-tts";

interface QuestionToolbarProps {
  question: string;
  autoRead: boolean;
  onAutoReadChange: (value: boolean) => void;
  voice: TtsControls;
}

const BUTTON_CLASS =
  "rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

const SELECT_CLASS =
  "rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:ring-indigo-950";

/** Read-aloud, mute, speed, voice, and auto-read controls. */
export function QuestionToolbar({
  question,
  autoRead,
  onAutoReadChange,
  voice,
}: QuestionToolbarProps) {
  if (!voice.ttsSupported) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <button
        type="button"
        onClick={() =>
          voice.speaking ? voice.stopSpeaking() : voice.speak(question)
        }
        aria-label={
          voice.speaking
            ? "Stop reading the question aloud"
            : "Read the question aloud"
        }
        className={BUTTON_CLASS}
      >
        {voice.speaking ? "Stop reading" : "Read question"}
      </button>
      <button
        type="button"
        onClick={voice.toggleMuted}
        aria-pressed={voice.muted}
        aria-label={voice.muted ? "Unmute question audio" : "Mute question audio"}
        className={BUTTON_CLASS}
      >
        {voice.muted ? "Unmute" : "Mute"}
      </button>
      <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
        Speed
        <select
          value={voice.rate}
          onChange={(event) => voice.setReadingRate(Number(event.target.value))}
          aria-label="Question reading speed"
          className={SELECT_CLASS}
        >
          <option value={0.75}>0.75×</option>
          <option value={0.9}>0.9×</option>
          <option value={1}>1×</option>
          <option value={1.15}>1.15×</option>
          <option value={1.3}>1.3×</option>
          <option value={1.5}>1.5×</option>
        </select>
      </label>
      <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
        Voice
        <select
          value={voice.selectedVoiceURI}
          onChange={(event) => voice.setSelectedVoice(event.target.value)}
          aria-label="Question reading voice"
          title="Voices are provided by your browser and operating system"
          className={`max-w-[18rem] ${SELECT_CLASS}`}
        >
          <option value="">Default voice</option>
          {voice.voices.map((option) => (
            <option key={option.voiceURI} value={option.voiceURI}>
              {option.name} — {option.lang}
            </option>
          ))}
        </select>
      </label>
      <button type="button" onClick={voice.previewVoice} className={BUTTON_CLASS}>
        Preview
      </button>
      <span className="text-slate-500 dark:text-slate-400">
        {voice.voices.length > 0
          ? `${voice.voices.length} voices`
          : voice.voicesReady
            ? "No system voices"
            : "Loading voices…"}
      </span>
      <label className="flex cursor-pointer items-center gap-1.5 text-slate-600 dark:text-slate-400">
        <input
          type="checkbox"
          checked={autoRead}
          onChange={(event) => onAutoReadChange(event.target.checked)}
          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-400 dark:border-slate-600"
        />
        Auto-read
      </label>
    </div>
  );
}
