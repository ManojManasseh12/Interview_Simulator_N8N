"use client";

/**
 * Text-to-speech controls for the interview question.
 *
 * Uses the browser's `speechSynthesis` only: no backend call, no upload, and
 * no automatic submission. Preferences (mute, voice, speed) persist locally.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  MAX_RATE,
  MIN_RATE,
  prepareVoices,
} from "@/lib/voice-logic";

const MUTE_KEY = "interview-voice-muted";
const RATE_KEY = "interview-voice-rate";
const VOICE_KEY = "interview-voice-voice";

function subscribeToBrowserCapabilities() {
  return () => {};
}

function getSpeechSynthesisSupport(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function getServerSpeechSynthesisSupport(): boolean {
  return false;
}

export function useTts() {
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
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
    try {
      // Read the persisted preference after hydration to avoid SSR mismatch.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMuted(window.localStorage.getItem(MUTE_KEY) === "1");
    } catch {
      // Private browsing; keep the default (unmuted).
    }
  }, []);

  useEffect(() => {
    try {
      const stored = Number(window.localStorage.getItem(RATE_KEY));
      if (Number.isFinite(stored) && stored >= MIN_RATE && stored <= MAX_RATE) {
        // Read the persisted preference after hydration to avoid SSR mismatch.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setRate(stored);
      }
    } catch {
      // Private browsing; keep the default speed.
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VOICE_KEY) ?? "";
      selectedVoiceRef.current = saved;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedVoiceURI(saved);
    } catch {
      // Private browsing; use the system default voice.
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

  const stopSpeaking = useCallback(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    window.speechSynthesis.cancel();
    speechIdRef.current += 1;
    lastSpokenRef.current = "";
    setSpeaking(false);
  }, []);

  const speakWithRate = useCallback(
    (text: string, speechRate: number, force = false) => {
      if (
        !text.trim() ||
        (!force && muted) ||
        typeof window === "undefined" ||
        !("speechSynthesis" in window)
      ) {
        return;
      }
      const synth = window.speechSynthesis;
      synth.cancel();
      const speechId = speechIdRef.current + 1;
      speechIdRef.current = speechId;
      const utterance = new SpeechSynthesisUtterance(text);
      const chosen = voicesRef.current.find(
        (voice) => voice.voiceURI === selectedVoiceRef.current,
      );
      // Match the utterance language to the chosen voice; some browsers
      // ignore a voice whose language differs from `utterance.lang`.
      utterance.lang = chosen?.lang ?? navigator.language ?? "en-US";
      utterance.rate = speechRate;
      utterance.pitch = 1;
      if (chosen) utterance.voice = chosen;
      utterance.onend = () => {
        if (speechIdRef.current === speechId) setSpeaking(false);
      };
      utterance.onerror = () => {
        if (speechIdRef.current === speechId) setSpeaking(false);
      };
      lastSpokenRef.current = text;
      setSpeaking(true);
      synth.speak(utterance);
    },
    [muted],
  );

  const speak = useCallback(
    (text: string) => speakWithRate(text, rate),
    [rate, speakWithRate],
  );

  const setReadingRate = useCallback(
    (next: number) => {
      const clamped = Math.min(MAX_RATE, Math.max(MIN_RATE, next));
      setRate(clamped);
      try {
        window.localStorage.setItem(RATE_KEY, String(clamped));
      } catch {
        // Best effort only.
      }
      if (speaking && lastSpokenRef.current) {
        // Apply the new speed immediately to the question being read.
        speakWithRate(lastSpokenRef.current, clamped);
      }
    },
    [speaking, speakWithRate],
  );

  const setSelectedVoice = useCallback(
    (voiceURI: string) => {
      selectedVoiceRef.current = voiceURI;
      setSelectedVoiceURI(voiceURI);
      try {
        window.localStorage.setItem(VOICE_KEY, voiceURI);
      } catch {
        // Best effort only.
      }
      if (speaking && lastSpokenRef.current) {
        // Apply the new voice immediately to the question being read.
        speakWithRate(lastSpokenRef.current, rate);
      }
    },
    [rate, speaking, speakWithRate],
  );

  const previewVoice = useCallback(() => {
    speakWithRate(
      "Hello. This is how I will read the interview question.",
      rate,
      true,
    );
  }, [rate, speakWithRate]);

  const toggleMuted = useCallback(() => {
    setMuted((previous) => {
      const next = !previous;
      try {
        window.localStorage.setItem(MUTE_KEY, next ? "1" : "0");
      } catch {
        // Ignored.
      }
      if (next && typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        speechIdRef.current += 1;
        lastSpokenRef.current = "";
      }
      return next;
    });
    setSpeaking(false);
  }, []);

  return {
    ttsSupported,
    muted,
    rate,
    setReadingRate,
    voices,
    voicesReady,
    selectedVoiceURI,
    setSelectedVoice,
    previewVoice,
    toggleMuted,
    speak,
    stopSpeaking,
    speaking,
  };
}

export type TtsControls = ReturnType<typeof useTts>;
