"use client";

import { useEffect } from "react";

import { api } from "@/lib/api";
import {
  audioWorkletSupported,
  browserSpeechSupported,
  resolveVoiceCapabilities,
} from "@/features/voice/lib/stt-support";

export function useVoiceCapabilities({
  enabled,
  setStreamingAvailable,
  setServerProviders,
  setStreamProvider,
  setStreamMaxSeconds,
  setInputMode,
}: {
  enabled: boolean;
  setStreamingAvailable: (value: boolean) => void;
  setServerProviders: (value: string[]) => void;
  setStreamProvider: (value: string | null) => void;
  setStreamMaxSeconds: (value: number) => void;
  setInputMode: (
    value: ReturnType<typeof resolveVoiceCapabilities>["inputMode"],
  ) => void;
}) {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let cancelled = false;
    const browserSupported = browserSpeechSupported();
    const workletSupported = audioWorkletSupported();

    void api
      .health()
      .then((health) => {
        if (cancelled) return;
        const caps = resolveVoiceCapabilities(
          health.voice,
          browserSupported,
          workletSupported,
        );
        setStreamingAvailable(caps.streamingAvailable);
        setServerProviders(caps.serverProviders);
        setStreamProvider(caps.streamProvider);
        if (caps.streamMaxSeconds !== null) {
          setStreamMaxSeconds(caps.streamMaxSeconds);
        }
        setInputMode(caps.inputMode);
      })
      .catch(() => {
        if (cancelled) return;
        // Health failed but the session loaded: prefer browser STT, otherwise
        // let the user type rather than showing a broken mic.
        setStreamingAvailable(false);
        setServerProviders([]);
        setStreamProvider(null);
        setInputMode(browserSupported ? "browser" : "none");
      });

    return () => {
      cancelled = true;
    };
  }, [
    enabled,
    setInputMode,
    setServerProviders,
    setStreamMaxSeconds,
    setStreamProvider,
    setStreamingAvailable,
  ]);
}
