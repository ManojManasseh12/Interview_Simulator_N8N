"use client";

import { useRef } from "react";

import type { SpeechRecognitionLike } from "@/features/voice/lib/stt-support";

export function useSttRefs() {
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number | null>(null);
  const resultTextRef = useRef("");
  const discardRef = useRef(false);
  const consentRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const capTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const graceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stoppingRef = useRef(false);
  const streamIdRef = useRef(0);
  const streamBaseRef = useRef("");
  const streamTextRef = useRef("");

  return {
    recognitionRef,
    recorderRef,
    streamRef,
    chunksRef,
    startedAtRef,
    resultTextRef,
    discardRef,
    consentRef,
    wsRef,
    audioContextRef,
    sourceRef,
    workletRef,
    gainRef,
    capTimerRef,
    graceTimerRef,
    stoppingRef,
    streamIdRef,
    streamBaseRef,
    streamTextRef,
  };
}

export type SttRefs = ReturnType<typeof useSttRefs>;
