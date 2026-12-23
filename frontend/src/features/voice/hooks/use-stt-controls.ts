"use client";

import { useCallback } from "react";

import { writeConsent } from "@/features/voice/lib/stt-support";
import type { SttRefs } from "@/features/voice/hooks/use-stt-refs";
import type { SttState } from "@/features/voice/hooks/use-stt-state";
import type { SttStreamControls } from "@/features/voice/hooks/use-stt-stream-controls";

export function useSttConsent(state: SttState, refs: SttRefs) {
  const { setConsentGranted, setConsentRequired } = state;
  const { consentRef } = refs;

  const grantConsent = useCallback(() => {
    consentRef.current = true;
    setConsentGranted(true);
    setConsentRequired(false);
    writeConsent();
  }, [consentRef, setConsentGranted, setConsentRequired]);

  const dismissConsent = useCallback(() => {
    setConsentRequired(false);
  }, [setConsentRequired]);

  return { grantConsent, dismissConsent };
}

export function useSttStartControls({
  enabled,
  onBeforeStart,
  state,
  refs,
  startStream,
  startServer,
  startBrowser,
  grantConsent,
}: {
  enabled: boolean;
  onBeforeStart?: () => void;
  state: SttState;
  refs: SttRefs;
  startStream: () => Promise<void>;
  startServer: () => Promise<void>;
  startBrowser: () => void;
  grantConsent: () => void;
}) {
  const {
    inputMode,
    status,
    setStatus,
    setError,
    setLiveTranscript,
    setConsentRequired,
  } = state;
  const { consentRef } = refs;

  const start = useCallback(async () => {
    if (!enabled || inputMode === "none") {
      setStatus("unsupported");
      setError("Voice input isn't available here. Please type your answer.");
      return;
    }
    if (status === "listening" || status === "transcribing") return;
    if (!consentRef.current) {
      setError(null);
      setConsentRequired(true);
      return;
    }
    setError(null);
    setLiveTranscript("");
    // Never let the microphone transcribe the question we are reading aloud.
    onBeforeStart?.();
    if (inputMode === "stream") {
      await startStream();
    } else if (inputMode === "browser") {
      startBrowser();
    } else {
      await startServer();
    }
  }, [
    consentRef, enabled, inputMode, onBeforeStart, setConsentRequired, setError,
    setLiveTranscript, setStatus, startBrowser, startServer, startStream, status,
  ]);

  const grantConsentAndStart = useCallback(async () => {
    grantConsent();
    await start();
  }, [grantConsent, start]);

  return { start, grantConsentAndStart };
}

export function useSttStopControls({
  state,
  refs,
  streamControls,
}: {
  state: SttState;
  refs: SttRefs;
  streamControls: SttStreamControls;
}) {
  const { status, inputMode, setStatus, setLiveTranscript, setError } = state;
  const {
    recognitionRef,
    recorderRef,
    discardRef,
    streamIdRef,
    wsRef,
    audioContextRef,
  } = refs;
  const { stopStreaming, finishStreaming, releaseMicrophone } = streamControls;

  const stop = useCallback(() => {
    if (status !== "listening") return;
    discardRef.current = false;
    if (inputMode === "stream") {
      stopStreaming();
      return;
    }
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    if (recorderRef.current) {
      setStatus("transcribing");
      recorderRef.current.stop();
    }
  }, [
    discardRef, inputMode, recognitionRef, recorderRef, setStatus, status,
    stopStreaming,
  ]);

  const cancel = useCallback(() => {
    streamIdRef.current += 1;
    discardRef.current = true;
    if (wsRef.current || audioContextRef.current) {
      finishStreaming("idle");
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignored.
      }
      recognitionRef.current = null;
    }
    if (recorderRef.current) {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignored.
      }
      recorderRef.current = null;
    }
    releaseMicrophone();
    setLiveTranscript("");
    setStatus("idle");
    setError(null);
  }, [
    audioContextRef, discardRef, finishStreaming, recognitionRef, recorderRef,
    releaseMicrophone, setError, setLiveTranscript, setStatus, streamIdRef, wsRef,
  ]);

  const clearError = useCallback(() => {
    setError(null);
    setStatus((current) => (current === "error" ? "idle" : current));
  }, [setError, setStatus]);

  return { stop, cancel, clearError };
}
