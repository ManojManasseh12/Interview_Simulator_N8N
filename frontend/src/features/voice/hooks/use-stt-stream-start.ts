"use client";

import { useCallback } from "react";

import { api, voiceSocketUrl } from "@/lib/api";
import { getAccessToken } from "@/lib/supabase";
import { connectionErrorMessage, voiceErrorMessage } from "@/features/voice/lib/voice-logic";
import {
  attachStreamSocketHandlers,
  startAudioPipeline,
} from "@/features/voice/lib/stt-stream-helpers";
import {
  microphoneFailure,
  openVoiceSocket,
  releaseStreamTracks,
} from "@/features/voice/lib/stt-support";
import type { SttRefs } from "@/features/voice/hooks/use-stt-refs";
import type { SttState } from "@/features/voice/hooks/use-stt-state";
import type { SttStreamControls } from "@/features/voice/hooks/use-stt-stream-controls";

type StreamSetup =
  | { kind: "cancelled" }
  | { kind: "ticket-error"; error: unknown }
  | { kind: "mic-error"; failure: ReturnType<typeof microphoneFailure> }
  | { kind: "socket-error"; error: unknown }
  | {
      kind: "ready";
      media: MediaStream;
      socket: WebSocket;
      sampleRate: number;
    };

async function setupStream(
  sessionId: string,
  isCurrent: () => boolean,
  streamRef: { current: MediaStream | null },
): Promise<StreamSetup> {
  let ticket;
  try {
    const token = await getAccessToken();
    ticket = await api.createVoiceTicket(sessionId, token);
  } catch (error) {
    return { kind: "ticket-error", error };
  }
  if (!isCurrent()) return { kind: "cancelled" };

  let media: MediaStream;
  try {
    media = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (error) {
    return { kind: "mic-error", failure: microphoneFailure(error) };
  }
  if (!isCurrent()) {
    media.getTracks().forEach((track) => track.stop());
    return { kind: "cancelled" };
  }
  streamRef.current = media;

  let socket: WebSocket;
  try {
    socket = await openVoiceSocket(voiceSocketUrl(), ticket.ticket);
  } catch (error) {
    if (!isCurrent()) return { kind: "cancelled" };
    releaseStreamTracks(streamRef);
    return { kind: "socket-error", error };
  }
  if (!isCurrent()) {
    socket.close();
    releaseStreamTracks(streamRef);
    return { kind: "cancelled" };
  }
  return { kind: "ready", media, socket, sampleRate: ticket.sample_rate };
}

interface StreamStartContext {
  sessionId: string;
  setStatus: SttState["setStatus"];
  setError: SttState["setError"];
  setLiveTranscript: SttState["setLiveTranscript"];
  getBaseTextRef: SttState["getBaseTextRef"];
  streamRef: SttRefs["streamRef"];
  wsRef: SttRefs["wsRef"];
  audioContextRef: SttRefs["audioContextRef"];
  sourceRef: SttRefs["sourceRef"];
  workletRef: SttRefs["workletRef"];
  gainRef: SttRefs["gainRef"];
  capTimerRef: SttRefs["capTimerRef"];
  stoppingRef: SttRefs["stoppingRef"];
  streamIdRef: SttRefs["streamIdRef"];
  streamBaseRef: SttRefs["streamBaseRef"];
  streamTextRef: SttRefs["streamTextRef"];
  finishStreaming: SttStreamControls["finishStreaming"];
  stopStreaming: SttStreamControls["stopStreaming"];
  applyStreamTranscript: SttStreamControls["applyStreamTranscript"];
  streamMaxSeconds: number;
}

async function startStreaming({
  sessionId,
  setStatus,
  setError,
  setLiveTranscript,
  getBaseTextRef,
  streamRef,
  wsRef,
  audioContextRef,
  sourceRef,
  workletRef,
  gainRef,
  capTimerRef,
  stoppingRef,
  streamIdRef,
  streamBaseRef,
  streamTextRef,
  finishStreaming,
  stopStreaming,
  applyStreamTranscript,
  streamMaxSeconds,
}: StreamStartContext): Promise<void> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia
  ) {
    setStatus("unsupported");
    setError("This browser can't record audio. Please type your answer.");
    return;
  }
  if (typeof AudioWorkletNode === "undefined") {
    setStatus("unsupported");
    setError(
      "This browser can't stream microphone audio. Please type your answer.",
    );
    return;
  }

  setError(null);
  setLiveTranscript("");
  streamTextRef.current = "";
  streamBaseRef.current = (getBaseTextRef.current?.() ?? "").trim();
  const streamId = streamIdRef.current + 1;
  streamIdRef.current = streamId;
  const isCurrent = () => streamIdRef.current === streamId;

  const setup = await setupStream(sessionId, isCurrent, streamRef);
  if (setup.kind === "cancelled") return;
  if (setup.kind === "ticket-error") {
    setStatus("error");
    setError(voiceErrorMessage(setup.error));
    return;
  }
  if (setup.kind === "mic-error") {
    setStatus(setup.failure.status);
    setError(setup.failure.error);
    return;
  }
  if (setup.kind === "socket-error") {
    setStatus("error");
    setError(connectionErrorMessage(setup.error));
    return;
  }

  wsRef.current = setup.socket;
  stoppingRef.current = false;
  attachStreamSocketHandlers(setup.socket, {
    setError,
    finishStreaming,
    applyStreamTranscript,
    stoppingRef,
  });

  const started = await startAudioPipeline({
    media: setup.media,
    sampleRate: setup.sampleRate,
    isCurrent,
    refs: { audioContextRef, sourceRef, workletRef, gainRef, wsRef },
  });
  if (!isCurrent()) return;
  if (!started) {
    finishStreaming("error");
    setError(
      "We couldn't start live voice capture. Please type your answer instead.",
    );
    return;
  }

  capTimerRef.current = setTimeout(
    () => stopStreaming(),
    Math.max(1, streamMaxSeconds) * 1000,
  );
  setStatus("listening");
}

export function useSttStreamStart(
  sessionId: string,
  state: SttState,
  refs: SttRefs,
  controls: SttStreamControls,
) {
  const { setStatus, setError, setLiveTranscript, getBaseTextRef } = state;
  const {
    streamRef,
    wsRef,
    audioContextRef,
    sourceRef,
    workletRef,
    gainRef,
    capTimerRef,
    stoppingRef,
    streamIdRef,
    streamBaseRef,
    streamTextRef,
  } = refs;
  const { finishStreaming, stopStreaming, applyStreamTranscript } = controls;
  const streamMaxSeconds = state.streamMaxSeconds;

  return useCallback(
    () =>
      startStreaming({
        sessionId,
        setStatus,
        setError,
        setLiveTranscript,
        getBaseTextRef,
        streamRef,
        wsRef,
        audioContextRef,
        sourceRef,
        workletRef,
        gainRef,
        capTimerRef,
        stoppingRef,
        streamIdRef,
        streamBaseRef,
        streamTextRef,
        finishStreaming,
        stopStreaming,
        applyStreamTranscript,
        streamMaxSeconds,
      }),
    [
      applyStreamTranscript, audioContextRef, capTimerRef, finishStreaming,
      gainRef, getBaseTextRef, sessionId, setError, setLiveTranscript, setStatus,
      sourceRef, stopStreaming, stoppingRef, streamBaseRef, streamIdRef,
      streamMaxSeconds, streamRef, streamTextRef, workletRef, wsRef,
    ],
  );
}
