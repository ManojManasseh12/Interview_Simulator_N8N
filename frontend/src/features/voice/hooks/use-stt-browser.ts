"use client";

import { useCallback } from "react";

import {
  getSpeechRecognitionCtor,
  type SpeechRecognitionLike,
} from "@/features/voice/lib/stt-support";
import type { SttRefs } from "@/features/voice/hooks/use-stt-refs";
import type { SttState } from "@/features/voice/hooks/use-stt-state";

interface RecognitionContext {
  recognitionRef: { current: SpeechRecognitionLike | null };
  resultTextRef: { current: string };
  discardRef: { current: boolean };
  onTranscriptRef: { current: (text: string) => void };
  setLiveTranscript: (value: string) => void;
  setStatus: (value: SttState["status"]) => void;
  setError: (value: string | null) => void;
}

function attachRecognitionHandlers(
  recognition: SpeechRecognitionLike,
  ctx: RecognitionContext,
): void {
  recognition.onresult = (event) => {
    let interim = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      const transcript = result[0]?.transcript ?? "";
      if (result.isFinal) {
        ctx.resultTextRef.current += `${transcript} `;
      } else {
        interim += transcript;
      }
    }
    ctx.setLiveTranscript(interim);
  };

  recognition.onerror = (event) => {
    if (event.error === "aborted") return;
    ctx.recognitionRef.current = null;
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      ctx.setStatus("denied");
      ctx.setError(
        "Microphone access was denied. You can type your answer instead.",
      );
    } else if (event.error === "no-speech") {
      ctx.setStatus("error");
      ctx.setError("We didn't hear anything. Try again or type your answer.");
    } else {
      ctx.setStatus("error");
      ctx.setError("Voice input stopped. You can type your answer.");
    }
  };

  recognition.onend = () => {
    ctx.recognitionRef.current = null;
    ctx.setLiveTranscript("");
    const text = ctx.resultTextRef.current.trim();
    ctx.resultTextRef.current = "";
    if (ctx.discardRef.current) {
      ctx.discardRef.current = false;
      return;
    }
    if (text) {
      ctx.onTranscriptRef.current(text);
      ctx.setStatus("review");
    } else {
      ctx.setStatus("idle");
    }
  };
}

export function useSttBrowser(state: SttState, refs: SttRefs) {
  const { setInputMode, setStatus, setError, setLiveTranscript, onTranscriptRef } =
    state;
  const { recognitionRef, resultTextRef, discardRef } = refs;

  const startBrowser = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setInputMode("none");
      setStatus("unsupported");
      setError(
        "Voice input isn't available in this browser. Please type your answer.",
      );
      return;
    }

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || "en-US";
    resultTextRef.current = "";
    discardRef.current = false;

    attachRecognitionHandlers(recognition, {
      recognitionRef,
      resultTextRef,
      discardRef,
      onTranscriptRef,
      setLiveTranscript,
      setStatus,
      setError,
    });

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setError(null);
      setStatus("listening");
    } catch {
      recognitionRef.current = null;
      setStatus("error");
      setError("We couldn't start voice input. You can type your answer.");
    }
  }, [
    discardRef, onTranscriptRef, recognitionRef, resultTextRef, setError,
    setInputMode, setLiveTranscript, setStatus,
  ]);

  return startBrowser;
}
