"use client";

import type { FormEvent, KeyboardEvent } from "react";

import type { InterviewSession, TurnLog } from "@/lib/api";
import type { VoiceControls } from "@/features/voice/hooks/use-voice";
import { ActiveInterviewError } from "./ActiveInterviewError";
import { EarlierAnswers } from "./EarlierAnswers";
import { InterviewProgress } from "./InterviewProgress";
import { InterviewSidebar } from "./InterviewSidebar";
import { QuestionPanel } from "./QuestionPanel";
import { TurnFeedback } from "./TurnFeedback";

export function ActiveInterviewView({
  session,
  canManage,
  answer,
  updateAnswer,
  answerError,
  failedAnswer,
  failedSkip,
  submitting,
  submitAnswer,
  lastTurn,
  turnNumber,
  totalTurns,
  progress,
  autoRead,
  setAutoRead,
  voice,
  handleSubmit,
  handleAnswerKeyDown,
}: {
  session: InterviewSession;
  canManage: boolean;
  answer: string;
  updateAnswer: (value: string) => void;
  answerError: string | null;
  failedAnswer: string | null;
  failedSkip: boolean;
  submitting: boolean;
  submitAnswer: (text: string, skip?: boolean) => Promise<void>;
  lastTurn: TurnLog | null;
  turnNumber: number;
  totalTurns: number;
  progress: number;
  autoRead: boolean;
  setAutoRead: (value: boolean) => void;
  voice: VoiceControls;
  handleSubmit: (event: FormEvent<HTMLFormElement>) => void;
  handleAnswerKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
}) {
  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_290px]">
      <div>
        <InterviewProgress
          answered={session.history.length}
          turnNumber={turnNumber}
          totalTurns={totalTurns}
          progress={progress}
        />

        {answerError && (
          <ActiveInterviewError
            answerError={answerError}
            failedAnswer={failedAnswer}
            failedSkip={failedSkip}
            submitting={submitting}
            submitAnswer={submitAnswer}
          />
        )}

        {lastTurn && <TurnFeedback turn={lastTurn} showScores={canManage} />}

        <QuestionPanel
          session={session}
          turnNumber={turnNumber}
          autoRead={autoRead}
          setAutoRead={setAutoRead}
          voice={voice}
          answer={answer}
          updateAnswer={updateAnswer}
          handleSubmit={handleSubmit}
          handleAnswerKeyDown={handleAnswerKeyDown}
          submitAnswer={submitAnswer}
          submitting={submitting}
        />

        <EarlierAnswers history={session.history} showScores={canManage} />
      </div>

      <InterviewSidebar session={session} canSeeScores={canManage} />
    </div>
  );
}
