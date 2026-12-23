"use client";

import { useEffect } from "react";

import type { SttRefs } from "@/features/voice/hooks/use-stt-refs";
import type { SttState } from "@/features/voice/hooks/use-stt-state";

type HiddenRefs = Pick<
  SttRefs,
  "recognitionRef" | "recorderRef" | "wsRef" | "audioContextRef" | "discardRef"
>;

function stopCaptureOnHidden({
  refs,
  finishStreaming,
  releaseMicrophone,
  setStatus,
}: {
  refs: HiddenRefs;
  finishStreaming: (outcome: "review" | "error" | "idle") => void;
  releaseMicrophone: () => void;
  setStatus: SttState["setStatus"];
}) {
  const { recognitionRef, recorderRef, wsRef, audioContextRef, discardRef } =
    refs;
  discardRef.current = true;
  try {
    recognitionRef.current?.abort();
  } catch {
    // Ignored.
  }
  if (recorderRef.current) {
    try {
      recorderRef.current.stop();
    } catch {
      // Ignored.
    }
  }
  if (wsRef.current || audioContextRef.current) {
    finishStreaming("idle");
  }
  releaseMicrophone();
  setStatus((current) => (current === "listening" ? "idle" : current));
}

type CleanupRefs = Pick<
  SttRefs,
  | "recognitionRef"
  | "recorderRef"
  | "streamRef"
  | "discardRef"
  | "wsRef"
  | "audioContextRef"
  | "capTimerRef"
  | "graceTimerRef"
>;

function cleanupCapture(refs: CleanupRefs) {
  const {
    recognitionRef,
    recorderRef,
    streamRef,
    discardRef,
    wsRef,
    audioContextRef,
    capTimerRef,
    graceTimerRef,
  } = refs;
  discardRef.current = true;
  try {
    recognitionRef.current?.abort();
  } catch {
    // Ignored.
  }
  try {
    recorderRef.current?.stop();
  } catch {
    // Ignored.
  }
  if (capTimerRef.current) clearTimeout(capTimerRef.current);
  if (graceTimerRef.current) clearTimeout(graceTimerRef.current);
  const socket = wsRef.current;
  wsRef.current = null;
  if (socket) {
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
    try {
      socket.close();
    } catch {
      // Ignored.
    }
  }
  streamRef.current?.getTracks().forEach((track) => track.stop());
  streamRef.current = null;
  const context = audioContextRef.current;
  audioContextRef.current = null;
  if (context) {
    void context.close().catch(() => {
      // Ignored.
    });
  }
}

export function useSttLifecycle({
  enabled,
  state,
  refs,
  finishStreaming,
  releaseMicrophone,
  cancel,
}: {
  enabled: boolean;
  state: SttState;
  refs: SttRefs;
  finishStreaming: (outcome: "review" | "error" | "idle") => void;
  releaseMicrophone: () => void;
  cancel: () => void;
}) {
  const { setStatus } = state;
  const {
    recognitionRef,
    recorderRef,
    streamRef,
    discardRef,
    wsRef,
    audioContextRef,
    capTimerRef,
    graceTimerRef,
  } = refs;

  // Stop capturing when the interview is no longer active.
  useEffect(() => {
    if (!enabled) {
      // Disabling voice must release capture and reset transient voice state.
      cancel();
    }
  }, [enabled, cancel]);

  // Stop capturing when the tab is hidden; drop a half-finished recording.
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState !== "hidden") return;
      stopCaptureOnHidden({
        refs: { recognitionRef, recorderRef, wsRef, audioContextRef, discardRef },
        finishStreaming,
        releaseMicrophone,
        setStatus,
      });
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [
    audioContextRef,
    discardRef,
    finishStreaming,
    recognitionRef,
    recorderRef,
    releaseMicrophone,
    setStatus,
    wsRef,
  ]);

  // Release the mic, socket, and speech queue on unmount.
  useEffect(() => {
    return () =>
      cleanupCapture({
        recognitionRef,
        recorderRef,
        streamRef,
        discardRef,
        wsRef,
        audioContextRef,
        capTimerRef,
        graceTimerRef,
      });
  }, [
    audioContextRef,
    capTimerRef,
    discardRef,
    graceTimerRef,
    recognitionRef,
    recorderRef,
    streamRef,
    wsRef,
  ]);
}
