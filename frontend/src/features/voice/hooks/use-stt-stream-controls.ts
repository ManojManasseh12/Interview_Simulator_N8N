"use client";

import { useCallback } from "react";

import {
  STREAM_STOP_GRACE_MS,
  closeVoiceSocketRefs,
  releaseAudioCaptureRefs,
  releaseStreamTracks,
} from "@/features/voice/lib/stt-support";
import type { SttRefs } from "@/features/voice/hooks/use-stt-refs";
import type { SttState } from "@/features/voice/hooks/use-stt-state";

function useSttRelease(refs: SttRefs) {
  const {
    streamRef,
    wsRef,
    audioContextRef,
    sourceRef,
    workletRef,
    gainRef,
    capTimerRef,
  } = refs;

  const releaseMicrophone = useCallback(() => {
    releaseStreamTracks(streamRef);
  }, [streamRef]);

  const releaseAudioCapture = useCallback(() => {
    releaseAudioCaptureRefs({
      capTimerRef,
      workletRef,
      sourceRef,
      gainRef,
      audioContextRef,
      streamRef,
    });
  }, [
    audioContextRef,
    capTimerRef,
    gainRef,
    sourceRef,
    streamRef,
    workletRef,
  ]);

  const closeVoiceSocket = useCallback(() => {
    closeVoiceSocketRefs(wsRef);
  }, [wsRef]);

  return { releaseMicrophone, releaseAudioCapture, closeVoiceSocket };
}

function useSttStreamLifecycle(
  state: SttState,
  refs: SttRefs,
  releaseAudioCapture: () => void,
  closeVoiceSocket: () => void,
) {
  const { setStatus, setLiveTranscript } = state;
  const {
    wsRef,
    capTimerRef,
    graceTimerRef,
    stoppingRef,
    streamIdRef,
    streamTextRef,
  } = refs;

  const finishStreaming = useCallback(
    (outcome: "review" | "error" | "idle") => {
      streamIdRef.current += 1;
      stoppingRef.current = false;
      if (graceTimerRef.current) {
        clearTimeout(graceTimerRef.current);
        graceTimerRef.current = null;
      }
      releaseAudioCapture();
      closeVoiceSocket();
      setLiveTranscript("");
      if (outcome === "review") {
        setStatus(streamTextRef.current ? "review" : "idle");
      } else if (outcome === "idle") {
        setStatus("idle");
      } else {
        setStatus("error");
      }
    },
    [
      closeVoiceSocket,
      graceTimerRef,
      releaseAudioCapture,
      setLiveTranscript,
      setStatus,
      stoppingRef,
      streamIdRef,
      streamTextRef,
    ],
  );

  const stopStreaming = useCallback(() => {
    if (capTimerRef.current) {
      clearTimeout(capTimerRef.current);
      capTimerRef.current = null;
    }
    const socket = wsRef.current;
    if (!socket) {
      finishStreaming("review");
      return;
    }
    setStatus("transcribing");
    stoppingRef.current = true;
    // Release the microphone immediately; the socket stays open just long
    // enough for the provider's final transcript.
    releaseAudioCapture();
    try {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "stop" }));
      }
    } catch {
      // The close handler will finish cleanup.
    }
    if (graceTimerRef.current) clearTimeout(graceTimerRef.current);
    graceTimerRef.current = setTimeout(
      () => finishStreaming("review"),
      STREAM_STOP_GRACE_MS,
    );
  }, [
    capTimerRef,
    finishStreaming,
    graceTimerRef,
    releaseAudioCapture,
    setStatus,
    stoppingRef,
    wsRef,
  ]);

  return { finishStreaming, stopStreaming };
}

function useSttStreamTranscript(state: SttState, refs: SttRefs) {
  const { setLiveTranscript, onStreamTranscriptRef } = state;
  const { streamBaseRef, streamTextRef } = refs;

  return useCallback(
    (text: string) => {
      const spoken = text.trim();
      streamTextRef.current = spoken;
      const base = streamBaseRef.current;
      const combined = base ? (spoken ? `${base} ${spoken}` : base) : spoken;
      setLiveTranscript(spoken);
      onStreamTranscriptRef.current?.(combined);
    },
    [onStreamTranscriptRef, setLiveTranscript, streamBaseRef, streamTextRef],
  );
}

export function useSttStreamControls(state: SttState, refs: SttRefs) {
  const release = useSttRelease(refs);
  const lifecycle = useSttStreamLifecycle(
    state,
    refs,
    release.releaseAudioCapture,
    release.closeVoiceSocket,
  );
  const applyStreamTranscript = useSttStreamTranscript(state, refs);

  return { ...release, ...lifecycle, applyStreamTranscript };
}

export type SttStreamControls = ReturnType<typeof useSttStreamControls>;
