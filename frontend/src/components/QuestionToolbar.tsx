"use client";

import { useEffect, useRef, useState } from "react";

import type { TtsControls } from "@/lib/use-tts";

interface QuestionToolbarProps {
  question: string;
  autoRead: boolean;
  onAutoReadChange: (value: boolean) => void;
  voice: TtsControls;
}

const BUTTON_CLASS =
  "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

const ICON_BUTTON_CLASS =
  "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800";

const SELECT_CLASS =
  "w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:focus:ring-indigo-950";

const LABEL_CLASS =
  "text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-600 dark:text-slate-400";

/** Read-aloud button with an on-demand settings popover. */
export function QuestionToolbar({
  question,
  autoRead,
  onAutoReadChange,
  voice,
}: QuestionToolbarProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!voice.ttsSupported) return null;

  const selectedVoice = voice.voices.find(
    (option) => option.voiceURI === voice.selectedVoiceURI,
  );

  return (
    <div ref={containerRef} className="relative flex items-center gap-1">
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
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M4 8h2.5L10 4.5v11L6.5 12H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
          {voice.speaking ? (
            <path d="m13 7 4 6m0-6-4 6" />
          ) : (
            <path d="M13 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a7 7 0 0 1 0 9" />
          )}
        </svg>
        {voice.speaking ? "Stop" : "Listen"}
      </button>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="Question audio settings"
        aria-expanded={open}
        aria-controls="question-audio-settings"
        className={ICON_BUTTON_CLASS}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="10" cy="10" r="2.6" />
          <path d="M10 3.2v1.5M10 15.3v1.5M16.8 10h-1.5M4.7 10H3.2M14.8 5.2l-1 1M6.2 13.8l-1 1M14.8 14.8l-1-1M6.2 6.2l-1-1" />
        </svg>
      </button>

      {open && (
        <div
          id="question-audio-settings"
          role="dialog"
          aria-label="Question audio settings"
          className="absolute right-0 top-full z-30 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          <p className={LABEL_CLASS}>Voice</p>
          <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-200">
            {selectedVoice
              ? `${selectedVoice.name} — ${selectedVoice.lang}`
              : "Default voice"}
          </p>
          {voice.voices.length > 1 ? (
            <select
              value={voice.selectedVoiceURI}
              onChange={(event) =>
                voice.setSelectedVoice(event.target.value)
              }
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

          <div className="mt-3 grid gap-3">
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
      )}
    </div>
  );
}
