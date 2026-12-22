"use client";

import { useEffect, useState } from "react";

import type { InterviewSession } from "@/lib/api";
import { VOICE_ENABLED, useVoice } from "@/features/voice/hooks/use-voice";

export function useInterviewVoice({
  sessionId,
  session,
  appendTranscript,
  replaceTranscript,
  getAnswerDraft,
}: {
  sessionId: string;
  session: InterviewSession | null;
  appendTranscript: (text: string) => void;
  replaceTranscript: (text: string) => void;
  getAnswerDraft: () => string;
}) {
  const [autoRead, setAutoRead] = useState(false);
  const voice = useVoice({
    sessionId,
    enabled:
      VOICE_ENABLED &&
      Boolean(session) &&
      !session?.completed &&
      session?.session.status !== "invited",
    onTranscript: appendTranscript,
    onStreamTranscript: replaceTranscript,
    getBaseText: getAnswerDraft,
  });

  const currentQuestion = session?.current_question ?? "";
  const { speak: speakQuestion, muted: voiceMuted } = voice;

  // Auto-read is opt-in through a click, which also satisfies the browser's
  // user-gesture requirement for speech synthesis.
  useEffect(() => {
    if (!autoRead || !currentQuestion || voiceMuted) return;
    speakQuestion(currentQuestion);
  }, [autoRead, currentQuestion, voiceMuted, speakQuestion]);

  return { voice, currentQuestion, autoRead, setAutoRead };
}
