"use client";

import { useCallback } from "react";

import { pickRecorderMime } from "@/features/voice/lib/voice-logic";
import { attachRecorderHandlers } from "@/features/voice/lib/stt-recorder";
import { microphoneFailure } from "@/features/voice/lib/stt-support";
import type { SttRefs } from "@/features/voice/hooks/use-stt-refs";
import type { SttState } from "@/features/voice/hooks/use-stt-state";

export function useSttServer(
  state: SttState,
  refs: SttRefs,
  releaseMicrophone: () => void,
  uploadClip: (blob: Blob, durationMs: number) => void,
) {
  const { setStatus, setError, setLiveTranscript } = state;
  const { streamRef, recorderRef, chunksRef, startedAtRef, discardRef } = refs;

  const startServer = useCallback(async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setStatus("unsupported");
      setError("This browser can't record audio. Please type your answer.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickRecorderMime();
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      discardRef.current = false;

      attachRecorderHandlers(recorder, {
        chunksRef,
        startedAtRef,
        recorderRef,
        discardRef,
        setLiveTranscript,
        releaseMicrophone,
        uploadClip,
      });

      recorder.start(250);
      startedAtRef.current = Date.now();
      setError(null);
      setStatus("listening");
    } catch (err) {
      releaseMicrophone();
      const failure = microphoneFailure(err);
      setStatus(failure.status);
      setError(failure.error);
    }
  }, [
    chunksRef, discardRef, recorderRef, releaseMicrophone, setError,
    setLiveTranscript, setStatus, startedAtRef, streamRef, uploadClip,
  ]);

  return startServer;
}
