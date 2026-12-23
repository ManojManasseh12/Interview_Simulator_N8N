"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";

import {
  api,
  type CandidateProfileInput,
  type InterviewSession,
} from "@/lib/api";
import { friendlyMessage } from "@/lib/errors";
import { getAccessToken } from "@/lib/supabase";

interface SubmitVoiceControls {
  cancel: () => void;
  stopSpeaking: () => void;
}

export function useInterviewSubmit({
  sessionId,
  draftKey,
  answer,
  setAnswerError,
  setFailedAnswer,
  setFailedSkip,
  setSession,
  setAnswer,
  canManage,
  loadReport,
  voice,
}: {
  sessionId: string;
  draftKey: string;
  answer: string;
  setAnswerError: (value: string | null) => void;
  setFailedAnswer: (value: string | null) => void;
  setFailedSkip: (value: boolean) => void;
  setSession: (session: InterviewSession) => void;
  setAnswer: (value: string) => void;
  canManage: boolean;
  loadReport: (id: string) => void;
  voice: SubmitVoiceControls;
}) {
  const [submitting, setSubmitting] = useState(false);

  async function submitAnswer(text: string, skip = false) {
    const trimmed = text.trim();
    if (!trimmed || submitting) return;

    setAnswerError(null);
    setFailedAnswer(null);
    setFailedSkip(false);
    voice.cancel();
    voice.stopSpeaking();
    setSubmitting(true);
    try {
      const token = await getAccessToken();
      const result = await api.submitAnswer(sessionId, trimmed, token, skip);
      if (draftKey) {
        try {
          window.localStorage.removeItem(draftKey);
        } catch {
          // Ignored.
        }
      }
      setSession(result.state);
      setAnswer("");
      if (result.completed && canManage) void loadReport(sessionId);
    } catch (err) {
      setFailedAnswer(trimmed);
      setFailedSkip(skip);
      setAnswerError(
        friendlyMessage(
          err,
          "We couldn't evaluate your answer. Please retry.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitAnswer(answer);
  }

  function handleAnswerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void submitAnswer(answer);
    }
  }

  return { submitting, submitAnswer, handleSubmit, handleAnswerKeyDown };
}

export function useInterviewStart({
  sessionId,
  setSession,
}: {
  sessionId: string;
  setSession: (session: InterviewSession) => void;
}) {
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  async function handleStart(profile: CandidateProfileInput) {
    if (starting) return;
    setStartError(null);
    setStarting(true);
    try {
      const token = await getAccessToken();
      const state = await api.startSession(sessionId, profile, token);
      setSession(state);
    } catch (err) {
      setStartError(
        friendlyMessage(err, "We couldn't start the interview. Please retry."),
      );
    } finally {
      setStarting(false);
    }
  }

  return { starting, startError, handleStart };
}

export function useInterviewDownload({
  sessionId,
  setAnswerError,
}: {
  sessionId: string;
  setAnswerError: (value: string | null) => void;
}) {
  const [downloading, setDownloading] = useState(false);

  async function downloadPdf() {
    setDownloading(true);
    setAnswerError(null);
    try {
      const token = await getAccessToken();
      const blob = await api.fetchReportPdf(sessionId, token);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${sessionId}_interview_report.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setAnswerError(
        friendlyMessage(err, "We couldn't prepare the PDF. Please retry."),
      );
    } finally {
      setDownloading(false);
    }
  }

  return { downloading, downloadPdf };
}
