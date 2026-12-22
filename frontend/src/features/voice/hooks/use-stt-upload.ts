"use client";

import { useCallback } from "react";

import { api } from "@/lib/api";
import { getAccessToken } from "@/lib/supabase";
import { voiceErrorMessage } from "@/features/voice/lib/voice-logic";
import type { SttState } from "@/features/voice/hooks/use-stt-state";

export function useSttUpload(sessionId: string, state: SttState) {
  const { setStatus, setError, onTranscriptRef } = state;

  const uploadClip = useCallback(
    async (blob: Blob, durationMs: number) => {
      if (blob.size === 0) {
        setStatus("error");
        setError("We didn't hear anything. Try again or type your answer.");
        return;
      }
      setStatus("transcribing");
      setError(null);
      try {
        const token = await getAccessToken();
        const result = await api.transcribe(
          sessionId,
          blob,
          token,
          durationMs,
        );
        const text = result.text.trim();
        if (!text) {
          setStatus("error");
          setError(
            "We didn't catch any words. Please try again or type your answer.",
          );
          return;
        }
        onTranscriptRef.current(text);
        setStatus("review");
      } catch (err) {
        setStatus("error");
        setError(voiceErrorMessage(err));
      }
    },
    [onTranscriptRef, sessionId, setError, setStatus],
  );

  return uploadClip;
}
