"use client";

import { useParams } from "next/navigation";

import { useAuth } from "@/components/auth-provider";
import { ActiveInterviewView } from "./components/ActiveInterviewView";
import { CandidateCompletePanel } from "./components/CandidateCompletePanel";
import { CompletedPanel } from "./components/CompletedPanel";
import { InterviewHeader } from "./components/InterviewHeader";
import { InterviewLoadingSkeleton } from "./components/InterviewLoadingSkeleton";
import { InvitedView } from "./components/InvitedView";
import { LoadErrorView } from "./components/LoadErrorView";
import { useInterviewSession } from "./hooks/use-interview-session";

export default function InterviewPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId;
  const { role } = useAuth();
  // Default to the candidate-safe UI until the backend has resolved the role.
  const canManage = role === "admin";
  const state = useInterviewSession({ sessionId, canManage });
  const { session, loadError } = state;

  if (loadError) {
    return <LoadErrorView message={loadError} />;
  }
  if (!session) {
    return <InterviewLoadingSkeleton />;
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8">
      <InterviewHeader session={session} canManage={canManage} />

      {state.invited ? (
        <InvitedView
          inviteExpired={state.inviteExpired}
          inviteExpiry={state.inviteExpiry}
          starting={state.starting}
          startError={state.startError}
          onStart={state.handleStart}
        />
      ) : session.completed ? (
        canManage ? (
          <CompletedPanel
            report={state.report}
            reportError={state.reportError}
            downloading={state.downloading}
            status={session.session.status}
            history={session.history}
            onDownload={() => void state.downloadPdf()}
            onRetry={() => void state.loadReport(sessionId)}
          />
        ) : (
          <CandidateCompletePanel endedEarly={state.endedEarly} />
        )
      ) : (
        <ActiveInterviewView
          session={session}
          canManage={canManage}
          answer={state.answer}
          updateAnswer={state.updateAnswer}
          answerError={state.answerError}
          failedAnswer={state.failedAnswer}
          failedSkip={state.failedSkip}
          submitting={state.submitting}
          submitAnswer={state.submitAnswer}
          lastTurn={state.lastTurn}
          turnNumber={state.turnNumber}
          totalTurns={state.totalTurns}
          progress={state.progress}
          autoRead={state.autoRead}
          setAutoRead={state.setAutoRead}
          voice={state.voice}
          handleSubmit={state.handleSubmit}
          handleAnswerKeyDown={state.handleAnswerKeyDown}
        />
      )}
    </main>
  );
}
