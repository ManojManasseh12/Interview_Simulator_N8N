"use client";

import type { TtsControls } from "@/features/voice/hooks/use-tts";
import { QuestionAudioSettings } from "./QuestionAudioSettings";
import { QuestionListenButton } from "./QuestionListenButton";
import { QuestionSettingsButton } from "./QuestionSettingsButton";
import { useQuestionToolbarPopover } from "./use-question-toolbar-popover";

interface QuestionToolbarProps {
  question: string;
  autoRead: boolean;
  onAutoReadChange: (value: boolean) => void;
  voice: TtsControls;
}

/** Read-aloud button with an on-demand settings popover. */
export function QuestionToolbar({
  question,
  autoRead,
  onAutoReadChange,
  voice,
}: QuestionToolbarProps) {
  const { open, setOpen, containerRef } = useQuestionToolbarPopover();

  if (!voice.ttsSupported) return null;

  return (
    <div ref={containerRef} className="relative flex items-center gap-1">
      <QuestionListenButton
        speaking={voice.speaking}
        onToggle={() =>
          voice.speaking ? voice.stopSpeaking() : voice.speak(question)
        }
      />
      <QuestionSettingsButton
        open={open}
        onToggle={() => setOpen((value) => !value)}
      />

      {open && (
        <QuestionAudioSettings
          voice={voice}
          autoRead={autoRead}
          onAutoReadChange={onAutoReadChange}
        />
      )}
    </div>
  );
}
