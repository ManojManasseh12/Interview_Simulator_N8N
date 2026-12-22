import { MAX_RATE, MIN_RATE } from "@/features/voice/lib/voice-logic";

const MUTE_KEY = "interview-voice-muted";
const RATE_KEY = "interview-voice-rate";
const VOICE_KEY = "interview-voice-voice";

/** Read the persisted mute preference; keep the default (unmuted) on error. */
export function readMutedPreference(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    // Private browsing; keep the default (unmuted).
    return false;
  }
}

/** Read the persisted rate, or null when absent/invalid. */
export function readRatePreference(): number | null {
  try {
    const stored = Number(window.localStorage.getItem(RATE_KEY));
    if (Number.isFinite(stored) && stored >= MIN_RATE && stored <= MAX_RATE) {
      return stored;
    }
  } catch {
    // Private browsing; keep the default speed.
  }
  return null;
}

/** Read the persisted voice URI, or null when storage is unavailable. */
export function readVoicePreference(): string | null {
  try {
    return window.localStorage.getItem(VOICE_KEY) ?? "";
  } catch {
    // Private browsing; use the system default voice.
    return null;
  }
}

export function writeMutedPreference(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Ignored.
  }
}

export function writeRatePreference(rate: number): void {
  try {
    window.localStorage.setItem(RATE_KEY, String(rate));
  } catch {
    // Best effort only.
  }
}

export function writeVoicePreference(voiceURI: string): void {
  try {
    window.localStorage.setItem(VOICE_KEY, voiceURI);
  } catch {
    // Best effort only.
  }
}

/** Stop browser speech and invalidate any in-flight utterance callbacks. */
export function cancelSpeechSynthesis(
  speechIdRef: { current: number },
  lastSpokenRef: { current: string },
): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  speechIdRef.current += 1;
  lastSpokenRef.current = "";
}
