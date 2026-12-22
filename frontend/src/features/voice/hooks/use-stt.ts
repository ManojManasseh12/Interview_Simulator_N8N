"use client";

/**
 * Speech-to-text capture for the interview answer.
 *
 * Three transports, selected from `/api/health`:
 *   1. live AudioWorklet → ticket WebSocket → backend → provider,
 *   2. browser Web Speech API,
 *   3. MediaRecorder upload → backend provider chain.
 *
 * All three only produce text for the existing answer box. Nothing here
 * submits an answer or changes interview state.
 */

import { describeAudioDestination } from "@/features/voice/lib/voice-logic";
import { useSttBrowser } from "@/features/voice/hooks/use-stt-browser";
import {
  useSttConsent,
  useSttStartControls,
  useSttStopControls,
} from "@/features/voice/hooks/use-stt-controls";
import { useSttLifecycle } from "@/features/voice/hooks/use-stt-lifecycle";
import { useSttRefs } from "@/features/voice/hooks/use-stt-refs";
import { useSttServer } from "@/features/voice/hooks/use-stt-server";
import {
  useSttConsentEffect,
  useSttState,
} from "@/features/voice/hooks/use-stt-state";
import { useSttStreamControls } from "@/features/voice/hooks/use-stt-stream-controls";
import { useSttStreamStart } from "@/features/voice/hooks/use-stt-stream-start";
import { useSttUpload } from "@/features/voice/hooks/use-stt-upload";
import { useVoiceCapabilities } from "@/features/voice/hooks/use-voice-capabilities";

export interface UseSttOptions {
  sessionId: string;
  enabled: boolean;
  /** Receives the final transcript exactly once; the page appends it. */
  onTranscript: (text: string) => void;
  /** Receives the evolving live transcript; the page replaces the draft. */
  onStreamTranscript?: (text: string) => void;
  /** Text already in the answer box when live capture starts. */
  getBaseText?: () => string;
  /** Called before capture starts (for example, cancel read-aloud). */
  onBeforeStart?: () => void;
}

export function useStt({
  sessionId,
  enabled,
  onTranscript,
  onStreamTranscript,
  getBaseText,
  onBeforeStart,
}: UseSttOptions) {
  const state = useSttState({ onTranscript, onStreamTranscript, getBaseText });
  const refs = useSttRefs();
  useSttConsentEffect(refs.consentRef, state.setConsentGranted);
  useVoiceCapabilities({
    enabled,
    setStreamingAvailable: state.setStreamingAvailable,
    setServerProviders: state.setServerProviders,
    setStreamProvider: state.setStreamProvider,
    setStreamMaxSeconds: state.setStreamMaxSeconds,
    setInputMode: state.setInputMode,
  });

  const streamControls = useSttStreamControls(state, refs);
  const startStream = useSttStreamStart(sessionId, state, refs, streamControls);
  const uploadClip = useSttUpload(sessionId, state);
  const startServer = useSttServer(
    state,
    refs,
    streamControls.releaseMicrophone,
    uploadClip,
  );
  const startBrowser = useSttBrowser(state, refs);
  const { grantConsent, dismissConsent } = useSttConsent(state, refs);
  const { start, grantConsentAndStart } = useSttStartControls({
    enabled,
    onBeforeStart,
    state,
    refs,
    startStream,
    startServer,
    startBrowser,
    grantConsent,
  });
  const { stop, cancel, clearError } = useSttStopControls({
    state,
    refs,
    streamControls,
  });
  useSttLifecycle({
    enabled,
    state,
    refs,
    finishStreaming: streamControls.finishStreaming,
    releaseMicrophone: streamControls.releaseMicrophone,
    cancel,
  });

  const audioDestination = describeAudioDestination(
    state.inputMode,
    state.serverProviders,
    state.streamProvider,
  );

  return {
    status: state.status,
    error: state.error,
    liveTranscript: state.liveTranscript,
    inputMode: enabled ? state.inputMode : "none",
    audioDestination,
    canRecord: enabled && state.inputMode !== "none",
    recording: state.status === "listening",
    transcribing: state.status === "transcribing",
    busy: state.status === "transcribing",
    streaming: state.inputMode === "stream",
    streamingAvailable: state.streamingAvailable,
    streamMaxSeconds: state.streamMaxSeconds,
    consentGranted: state.consentGranted,
    consentRequired: state.consentRequired,
    start,
    stop,
    cancel,
    grantConsent,
    grantConsentAndStart,
    dismissConsent,
    clearError,
  };
}

export type SttControls = ReturnType<typeof useStt>;
