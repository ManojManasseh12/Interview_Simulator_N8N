"use client";

import { useEffect, useRef, useState } from "react";

import type { VoiceInputMode, VoiceStatus } from "@/features/voice/lib/voice-logic";
import { readConsent } from "@/features/voice/lib/stt-support";

export function useSttState({
  onTranscript,
  onStreamTranscript,
  getBaseText,
}: {
  onTranscript: (text: string) => void;
  onStreamTranscript?: (text: string) => void;
  getBaseText?: () => string;
}) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [inputMode, setInputMode] = useState<VoiceInputMode>("none");
  const [streamingAvailable, setStreamingAvailable] = useState(false);
  const [streamMaxSeconds, setStreamMaxSeconds] = useState(120);
  const [serverProviders, setServerProviders] = useState<string[]>([]);
  const [streamProvider, setStreamProvider] = useState<string | null>(null);
  const [consentGranted, setConsentGranted] = useState(false);
  const [consentRequired, setConsentRequired] = useState(false);

  const onTranscriptRef = useRef(onTranscript);
  const onStreamTranscriptRef = useRef(onStreamTranscript);
  const getBaseTextRef = useRef(getBaseText);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    onStreamTranscriptRef.current = onStreamTranscript;
  }, [onStreamTranscript]);

  useEffect(() => {
    getBaseTextRef.current = getBaseText;
  }, [getBaseText]);

  return {
    status,
    setStatus,
    error,
    setError,
    liveTranscript,
    setLiveTranscript,
    inputMode,
    setInputMode,
    streamingAvailable,
    setStreamingAvailable,
    streamMaxSeconds,
    setStreamMaxSeconds,
    serverProviders,
    setServerProviders,
    streamProvider,
    setStreamProvider,
    consentGranted,
    setConsentGranted,
    consentRequired,
    setConsentRequired,
    onTranscriptRef,
    onStreamTranscriptRef,
    getBaseTextRef,
  };
}

export type SttState = ReturnType<typeof useSttState>;

export function useSttConsentEffect(
  consentRef: { current: boolean },
  setConsentGranted: (granted: boolean) => void,
) {
  useEffect(() => {
    const granted = readConsent();
    consentRef.current = granted;
    setConsentGranted(granted);
  }, [consentRef, setConsentGranted]);
}
