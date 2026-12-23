"use client";

/**
 * Voice input/output for the interview page.
 *
 * Two independent pieces composed here:
 *
 * - **TTS** (`useTts`) reads the question with the browser's `speechSynthesis`;
 *   it never touches the backend and never auto-submits anything.
 * - **STT** (`useStt`) captures speech through the live WebSocket, the browser
 *   Web Speech API, or a server upload. The transcript fills the existing
 *   answer box; the candidate edits and submits through the normal flow.
 *
 * Voice is strictly additive: if anything is unsupported or fails, the typing
 * path keeps working.
 */

import { useStt } from "@/features/voice/hooks/use-stt";
import { useTts } from "@/features/voice/hooks/use-tts";

export const VOICE_ENABLED =
  process.env.NEXT_PUBLIC_VOICE_ENABLED !== "false";

export type { VoiceInputMode, VoiceStatus } from "@/features/voice/lib/voice-logic";

interface UseVoiceOptions {
  sessionId: string;
  enabled: boolean;
  /** Receives the final transcript exactly once; the page appends it. */
  onTranscript: (text: string) => void;
  /** Receives the evolving live transcript; the page replaces the draft. */
  onStreamTranscript?: (text: string) => void;
  /** Text already in the answer box when live capture starts. */
  getBaseText?: () => string;
}

export function useVoice(options: UseVoiceOptions) {
  const tts = useTts();
  const stt = useStt({
    ...options,
    // Starting the microphone must cancel read-aloud, otherwise the question
    // can be transcribed back into the answer.
    onBeforeStart: tts.stopSpeaking,
  });
  return { ...tts, ...stt };
}

export type VoiceControls = ReturnType<typeof useVoice>;
