"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { InterviewSession } from "@/lib/api";

export function useAnswerDraft(
  sessionId: string,
  session: InterviewSession | null,
) {
  const [answer, setAnswer] = useState("");
  const [answerError, setAnswerError] = useState<string | null>(null);
  const [failedAnswer, setFailedAnswer] = useState<string | null>(null);
  const [failedSkip, setFailedSkip] = useState(false);
  const answerRef = useRef("");

  const draftKey =
    session && !session.completed
      ? `interview-draft:${sessionId}:${session.history.length}`
      : "";

  function updateAnswer(value: string) {
    setAnswer(value);
    answerRef.current = value;
    if (!draftKey) return;
    try {
      window.localStorage.setItem(draftKey, value);
    } catch {
      // Private browsing or a full quota: autosave is best-effort.
    }
  }

  const appendTranscript = useCallback(
    (text: string) => {
      const base = answerRef.current.trim();
      updateAnswer(base ? `${base} ${text}` : text);
    },
    // updateAnswer only depends on the current draft key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draftKey],
  );

  const replaceTranscript = useCallback(
    (text: string) => {
      updateAnswer(text);
    },
    // updateAnswer only depends on the current draft key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draftKey],
  );

  const getAnswerDraft = useCallback(() => answerRef.current, []);

  // Keep the ref in sync when the draft is loaded or cleared without going
  // through updateAnswer (initial load, successful submit).
  useEffect(() => {
    answerRef.current = answer;
  }, [answer]);

  return {
    answer,
    setAnswer,
    answerError,
    setAnswerError,
    failedAnswer,
    setFailedAnswer,
    failedSkip,
    setFailedSkip,
    answerRef,
    draftKey,
    updateAnswer,
    appendTranscript,
    replaceTranscript,
    getAnswerDraft,
  };
}
