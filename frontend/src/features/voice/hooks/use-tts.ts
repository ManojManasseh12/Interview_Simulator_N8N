"use client";

/**
 * Text-to-speech controls for the interview question.
 *
 * Uses the browser's `speechSynthesis` only: no backend call, no upload, and
 * no automatic submission. Preferences (mute, voice, speed) persist locally.
 */

import { useTtsPlayback } from "@/features/voice/hooks/use-tts-playback";
import { useTtsVoices } from "@/features/voice/hooks/use-tts-voices";

export function useTts() {
  const voicesState = useTtsVoices();
  const playback = useTtsPlayback(voicesState);

  return {
    ttsSupported: voicesState.ttsSupported,
    muted: voicesState.muted,
    rate: voicesState.rate,
    voices: voicesState.voices,
    voicesReady: voicesState.voicesReady,
    selectedVoiceURI: voicesState.selectedVoiceURI,
    ...playback,
  };
}

export type TtsControls = ReturnType<typeof useTts>;
