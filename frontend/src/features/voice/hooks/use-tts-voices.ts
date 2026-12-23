"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { prepareVoices } from "@/features/voice/lib/voice-logic";
import {
  readMutedPreference,
  readRatePreference,
  readVoicePreference,
} from "@/features/voice/lib/tts-storage";

function subscribeToBrowserCapabilities() {
  return () => {};
}

function getSpeechSynthesisSupport(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function getServerSpeechSynthesisSupport(): boolean {
  return false;
}

export function useTtsVoices() {
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voicesReady, setVoicesReady] = useState(false);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState("");
  const ttsSupported = useSyncExternalStore(
    subscribeToBrowserCapabilities,
    getSpeechSynthesisSupport,
    getServerSpeechSynthesisSupport,
  );

  const lastSpokenRef = useRef("");
  const speechIdRef = useRef(0);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const selectedVoiceRef = useRef("");

  useEffect(() => {
    // Read persisted preferences after hydration to avoid SSR mismatch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMuted(readMutedPreference());
  }, []);

  useEffect(() => {
    const stored = readRatePreference();
    if (stored !== null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRate(stored);
    }
  }, []);

  useEffect(() => {
    const saved = readVoicePreference();
    if (saved !== null) {
      selectedVoiceRef.current = saved;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedVoiceURI(saved);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    const synth = window.speechSynthesis;
    const load = () => {
      const available = prepareVoices(synth.getVoices());
      voicesRef.current = available.voices;
      setVoices(available.voices);
      setVoicesReady(true);
    };
    // Some browsers populate voices asynchronously and fire voiceschanged.
    load();
    synth.addEventListener("voiceschanged", load);
    return () => synth.removeEventListener("voiceschanged", load);
  }, []);

  useEffect(() => {
    if (voices.length === 0) return;
    const saved = selectedVoiceRef.current;
    if (saved && !voices.some((voice) => voice.voiceURI === saved)) {
      // The saved voice is not available on this device; fall back safely.
      selectedVoiceRef.current = "";
      setSelectedVoiceURI("");
    }
  }, [voices]);

  return {
    ttsSupported,
    muted,
    setMuted,
    rate,
    setRate,
    voices,
    voicesReady,
    selectedVoiceURI,
    setSelectedVoiceURI,
    lastSpokenRef,
    speechIdRef,
    voicesRef,
    selectedVoiceRef,
  };
}
