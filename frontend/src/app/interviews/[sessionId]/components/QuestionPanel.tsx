"use client";

import type { FormEvent, KeyboardEvent } from "react";

import type { InterviewSession } from "@/lib/api";
import type { VoiceControls } from "@/features/voice/hooks/use-voice";
import { Eyebrow } from "@/components/ui";
import { QuestionToolbar } from "@/features/voice/components/QuestionToolbar";
import { AnswerComposer } from "./AnswerComposer";

export function QuestionPanel({
  session,
  turnNumber,
  autoRead,
  setAutoRead,
  voice,
  answer,
  updateAnswer,
  handleSubmit,
  handleAnswerKeyDown,
  submitAnswer,
  submitting,
}: {
  session: InterviewSession;
  turnNumber: number;
  autoRead: boolean;
  setAutoRead: (value: boolean) => void;
  voice: VoiceControls;
  answer: string;
  updateAnswer: (value: string) => void;
  handleSubmit: (event: FormEvent<HTMLFormElement>) => void;
  handleAnswerKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  submitAnswer: (text: string, skip?: boolean) => Promise<void>;
  submitting: boolean;
}) {
  return (
    <section className="mt-6 rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm ring-1 ring-indigo-100 dark:border-indigo-900/60 dark:bg-slate-950 dark:ring-indigo-950/60">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Eyebrow>
          Question {turnNumber}
          {session.current_competency
            ? ` · ${session.current_competency}`
            : ""}
        </Eyebrow>
        <QuestionToolbar
          question={session.current_question}
          autoRead={autoRead}
          onAutoReadChange={setAutoRead}
          voice={voice}
        />
      </div>
      <p className="mt-3 whitespace-pre-wrap text-xl font-medium leading-9 text-slate-900 dark:text-slate-50">
        {session.current_question}
      </p>
      <AnswerComposer
        answer={answer}
        updateAnswer={updateAnswer}
        handleSubmit={handleSubmit}
        handleAnswerKeyDown={handleAnswerKeyDown}
        submitAnswer={submitAnswer}
        submitting={submitting}
        voice={voice}
      />
    </section>
  );
}
