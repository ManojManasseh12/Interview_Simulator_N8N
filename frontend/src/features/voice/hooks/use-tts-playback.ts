"use client";

import { useCallback, useState } from "react";

import { MAX_RATE, MIN_RATE } from "@/features/voice/lib/voice-logic";
import {
  cancelSpeechSynthesis,
  writeMutedPreference,
  writeRatePreference,
  writeVoicePreference,
} from "@/features/voice/lib/tts-storage";
import type { useTtsVoices } from "@/features/voice/hooks/use-tts-voices";

type TtsState = ReturnType<typeof useTtsVoices>;

function buildUtterance(
  text: string,
  speechRate: number,
  chosen: SpeechSynthesisVoice | undefined,
  onSettled: () => void,
): SpeechSynthesisUtterance {
  const utterance = new SpeechSynthesisUtterance(text);
  // Match the utterance language to the chosen voice; some browsers ignore a
  // voice whose language differs from `utterance.lang`.
  utterance.lang = chosen?.lang ?? navigator.language ?? "en-US";
  utterance.rate = speechRate;
  utterance.pitch = 1;
  if (chosen) utterance.voice = chosen;
  utterance.onend = onSettled;
  utterance.onerror = onSettled;
  return utterance;
}

function speakText(
  state: TtsState,
  text: string,
  speechRate: number,
  force: boolean,
  setSpeaking: (value: boolean) => void,
) {
  const { speechIdRef, lastSpokenRef, voicesRef, selectedVoiceRef } = state;
  const synth = window.speechSynthesis;
  synth.cancel();
  const speechId = speechIdRef.current + 1;
  speechIdRef.current = speechId;
  const chosen = voicesRef.current.find(
    (voice) => voice.voiceURI === selectedVoiceRef.current,
  );
  const utterance = buildUtterance(text, speechRate, chosen, () => {
    if (speechIdRef.current === speechId) setSpeaking(false);
  });
  lastSpokenRef.current = text;
  setSpeaking(true);
  synth.speak(utterance);
}

function hasSpeech() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function useTtsPlayback(state: TtsState) {
  const { muted, setMuted, rate, setRate, setSelectedVoiceURI } = state;
  const { lastSpokenRef, speechIdRef, selectedVoiceRef } = state;
  const [speaking, setSpeaking] = useState(false);

  const stopSpeaking = useCallback(() => {
    if (!hasSpeech()) return;
    cancelSpeechSynthesis(speechIdRef, lastSpokenRef);
    setSpeaking(false);
  }, [lastSpokenRef, speechIdRef]);

  const speakWithRate = useCallback(
    (text: string, speechRate: number, force = false) => {
      if (!text.trim() || (!force && muted) || !hasSpeech()) return;
      speakText(state, text, speechRate, force, setSpeaking);
    },
    [muted, state],
  );

  const speak = useCallback(
    (text: string) => speakWithRate(text, rate),
    [rate, speakWithRate],
  );

  const setReadingRate = useCallback(
    (next: number) => {
      const clamped = Math.min(MAX_RATE, Math.max(MIN_RATE, next));
      setRate(clamped);
      writeRatePreference(clamped);
      if (speaking && lastSpokenRef.current) {
        speakWithRate(lastSpokenRef.current, clamped);
      }
    },
    [lastSpokenRef, setRate, speaking, speakWithRate],
  );

  const setSelectedVoice = useCallback(
    (voiceURI: string) => {
      selectedVoiceRef.current = voiceURI;
      setSelectedVoiceURI(voiceURI);
      writeVoicePreference(voiceURI);
      if (speaking && lastSpokenRef.current) {
        speakWithRate(lastSpokenRef.current, rate);
      }
    },
    [lastSpokenRef, rate, selectedVoiceRef, setSelectedVoiceURI, speaking, speakWithRate],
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
      writeMutedPreference(next);
      if (next) cancelSpeechSynthesis(speechIdRef, lastSpokenRef);
      return next;
    });
    setSpeaking(false);
  }, [lastSpokenRef, setMuted, speechIdRef]);

  return {
    setReadingRate,
    setSelectedVoice,
    previewVoice,
    toggleMuted,
    speak,
    stopSpeaking,
    speaking,
  };
}
