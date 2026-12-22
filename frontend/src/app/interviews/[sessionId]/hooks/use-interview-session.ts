"use client";

import { useState } from "react";

import type { InterviewSession } from "@/lib/api";
import { deriveInterviewView } from "../utils/interview-view";
import { useAnswerDraft } from "./use-answer-draft";
import {
  useInterviewDownload,
  useInterviewStart,
  useInterviewSubmit,
} from "./use-interview-actions";
import { useInterviewData } from "./use-interview-data";
import { useInterviewVoice } from "./use-interview-voice";

export function useInterviewSession({
  sessionId,
  canManage,
}: {
  sessionId: string;
  canManage: boolean;
}) {
  const [session, setSession] = useState<InterviewSession | null>(null);
  const draft = useAnswerDraft(sessionId, session);
  const data = useInterviewData({
    sessionId,
    canManage,
    session,
    setSession,
    setAnswer: draft.setAnswer,
  });
  const voiceState = useInterviewVoice({
    sessionId,
    session,
    appendTranscript: draft.appendTranscript,
    replaceTranscript: draft.replaceTranscript,
    getAnswerDraft: draft.getAnswerDraft,
  });
  const submit = useInterviewSubmit({
    sessionId,
    draftKey: draft.draftKey,
    answer: draft.answer,
    setAnswerError: draft.setAnswerError,
    setFailedAnswer: draft.setFailedAnswer,
    setFailedSkip: draft.setFailedSkip,
    setSession,
    setAnswer: draft.setAnswer,
    canManage,
    loadReport: data.loadReport,
    voice: voiceState.voice,
  });
  const start = useInterviewStart({ sessionId, setSession });
  const pdf = useInterviewDownload({
    sessionId,
    setAnswerError: draft.setAnswerError,
  });
  const view = deriveInterviewView(session, data.maxTurnsRule, data.loadedAt);

  return {
    session,
    report: data.report,
    loadError: data.loadError,
    reportError: data.reportError,
    answer: draft.answer,
    answerError: draft.answerError,
    failedAnswer: draft.failedAnswer,
    failedSkip: draft.failedSkip,
    submitting: submit.submitting,
    starting: start.starting,
    startError: start.startError,
    downloading: pdf.downloading,
    autoRead: voiceState.autoRead,
    setAutoRead: voiceState.setAutoRead,
    loadedAt: data.loadedAt,
    voice: voiceState.voice,
    currentQuestion: voiceState.currentQuestion,
    draftKey: draft.draftKey,
    ...view,
    updateAnswer: draft.updateAnswer,
    submitAnswer: submit.submitAnswer,
    handleSubmit: submit.handleSubmit,
    handleAnswerKeyDown: submit.handleAnswerKeyDown,
    handleStart: start.handleStart,
    downloadPdf: pdf.downloadPdf,
    loadReport: data.loadReport,
  };
}
