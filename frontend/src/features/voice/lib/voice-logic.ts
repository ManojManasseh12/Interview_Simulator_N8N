"use client";

/**
 * Pure helpers and shared types for voice input/output.
 *
 * Kept free of React and browser side effects so the behaviour that is easy to
 * get wrong (provider naming, voice-list pruning, error mapping) can be unit
 * tested without a DOM.
 */

import { ApiError } from "@/lib/api";

export type VoiceStatus =
  | "idle"
  | "listening"
  | "transcribing"
  | "review"
  | "unsupported"
  | "denied"
  | "error";

export type VoiceInputMode = "stream" | "browser" | "server" | "none";

export const MIN_RATE = 0.5;
export const MAX_RATE = 2;
export const MAX_VOICES = 300;
export const MAX_VARIANTS_PER_LANGUAGE = 8;

interface PreparedVoices {
  voices: SpeechSynthesisVoice[];
}

/**
 * Firefox on Linux exposes every speech-dispatcher voice variant, which can
 * be thousands of entries (e.g. `English (America)+Adam`). Rendering all of
 * them makes the native select freeze. Keep one base voice per locale and
 * only a few variants when a locale has no base voice.
 */
export function prepareVoices(all: SpeechSynthesisVoice[]): PreparedVoices {
  const seen = new Set<string>();
  const unique: SpeechSynthesisVoice[] = [];
  for (const voice of all) {
    const key = voice.voiceURI || `${voice.name}\u0000${voice.lang}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(voice);
  }

  const localesWithBase = new Set(
    unique
      .filter((voice) => !voice.name.includes("+"))
      .map((voice) => voice.lang),
  );

  const perLanguage = new Map<string, number>();
  const voices: SpeechSynthesisVoice[] = [];
  for (const voice of unique) {
    // speech-dispatcher variants are named `Language+Variant`.
    if (voice.name.includes("+") && localesWithBase.has(voice.lang)) {
      continue;
    }
    const count = perLanguage.get(voice.lang) ?? 0;
    if (count >= MAX_VARIANTS_PER_LANGUAGE) continue;
    perLanguage.set(voice.lang, count + 1);
    voices.push(voice);
    if (voices.length >= MAX_VOICES) break;
  }

  return { voices: sortVoices(voices) };
}

export function sortVoices(
  voices: SpeechSynthesisVoice[],
): SpeechSynthesisVoice[] {
  return [...voices].sort((left, right) => {
    const leftEnglish = left.lang.toLowerCase().startsWith("en") ? 0 : 1;
    const rightEnglish = right.lang.toLowerCase().startsWith("en") ? 0 : 1;
    if (leftEnglish !== rightEnglish) return leftEnglish - rightEnglish;
    const byLanguage = left.lang.localeCompare(right.lang);
    if (byLanguage !== 0) return byLanguage;
    return left.name.localeCompare(right.name);
  });
}

/** Human-readable provider names for the consent notice. */
const PROVIDER_LABELS: Record<string, string> = {
  deepgram: "Deepgram",
  groq: "Groq",
  openai: "OpenAI",
};

export function describeAudioDestination(
  mode: VoiceInputMode,
  providers: string[],
  streamProvider: string | null,
): string | null {
  if (mode === "stream") {
    return PROVIDER_LABELS[streamProvider ?? ""] ?? "Deepgram";
  }
  if (mode === "server") {
    if (providers.length === 0) return "a third-party transcription service";
    const names = providers.map(
      (provider) => PROVIDER_LABELS[provider] ?? provider,
    );
    return names.length === 1 ? names[0] : names.join(" or ");
  }
  if (mode === "browser") {
    return "your browser's speech recognition service (for example Google in Chrome)";
  }
  return null;
}

export function voiceErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 413) {
      return "That recording is too long or too large. Keep it short and try again.";
    }
    if (error.status === 415) {
      return "This browser recorded an audio format we can't read. Please type your answer.";
    }
    if (error.status === 422) {
      return "We didn't catch any words. Please try again or type your answer.";
    }
    if (error.status === 429) {
      return "Transcription is rate-limited right now. Please wait and try again, or type your answer.";
    }
    if (error.status === 502) {
      return "Transcription is unavailable right now. Please type your answer.";
    }
    if (error.status === 503) {
      return "Live voice input isn't available right now. Please type your answer.";
    }
    if (error.status === 409) {
      return "This interview is already complete.";
    }
    return error.message.replace(/^\d+\s*/, "");
  }
  if (error instanceof Error && error.message) return error.message;
  return "We couldn't transcribe that. Please type your answer.";
}

export function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  if (typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

/** Keep internal transport details out of the UI; show server messages as-is. */
export function connectionErrorMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message : "";
  if (detail && !/socket|websocket|timed out|closed|failed/i.test(detail)) {
    return detail;
  }
  return "Live voice couldn't connect. You can type your answer or try again.";
}
