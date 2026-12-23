"use client";

import type { SttControls } from "@/features/voice/hooks/use-stt";
import { VoiceConsentNotice } from "./VoiceConsentNotice";
import { VoiceRecordControls } from "./VoiceRecordControls";
import { VoiceStatusMessage } from "./VoiceStatusMessage";

interface VoiceAnswerInputProps {
  voice: SttControls;
  submitting: boolean;
}

/** Microphone controls, consent notice, live transcript, and errors. */
export function VoiceAnswerInput({ voice, submitting }: VoiceAnswerInputProps) {
  const visible =
    voice.canRecord || Boolean(voice.error) || voice.consentRequired;
  if (!visible) return null;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <VoiceRecordControls voice={voice} submitting={submitting} />
      <VoiceStatusMessage voice={voice} />
      <VoiceConsentNotice voice={voice} />
      {voice.liveTranscript && !voice.streaming && (
        <p className="w-full text-sm text-slate-600 dark:text-slate-400">
          {voice.liveTranscript}
        </p>
      )}
      {voice.error && (
        <p role="alert" className="w-full text-sm text-red-700 dark:text-red-300">
          {voice.error}
        </p>
      )}
    </div>
  );
}
