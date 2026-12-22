import type { FormEvent, KeyboardEvent } from "react";

import type { VoiceControls } from "@/features/voice/hooks/use-voice";
import { VoiceAnswerInput } from "@/features/voice/components/VoiceAnswerInput";

export function AnswerComposer({
  answer,
  updateAnswer,
  handleSubmit,
  handleAnswerKeyDown,
  submitAnswer,
  submitting,
  voice,
}: {
  answer: string;
  updateAnswer: (value: string) => void;
  handleSubmit: (event: FormEvent<HTMLFormElement>) => void;
  handleAnswerKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  submitAnswer: (text: string, skip?: boolean) => Promise<void>;
  submitting: boolean;
  voice: VoiceControls;
}) {
  return (
    <form onSubmit={handleSubmit} className="mt-6">
      <label
        htmlFor="answer"
        className="text-sm font-semibold text-slate-900 dark:text-slate-100"
      >
        Your answer
      </label>
      <VoiceAnswerInput voice={voice} submitting={submitting} />
      <textarea
        id="answer"
        value={answer}
        onChange={(event) => updateAnswer(event.target.value)}
        onKeyDown={handleAnswerKeyDown}
        rows={6}
        maxLength={10_000}
        required
        disabled={submitting}
        readOnly={voice.recording && voice.streaming}
        placeholder={
          submitting
            ? "Evaluating your answer…"
            : "Answer as you would in a real interview. Concrete examples and trade-offs score best."
        }
        className="mt-2 w-full resize-y rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm leading-6 text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-indigo-950 dark:disabled:bg-slate-900"
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-slate-500">
          {submitting
            ? "Evaluating your answer…"
            : `${answer.trim().length} characters · Ctrl+Enter to submit`}
          {!submitting &&
            answer.trim().length > 0 &&
            answer.trim().length < 40 && (
              <span className="ml-2 text-amber-700 dark:text-amber-300">
                Add a little more detail for a stronger answer.
              </span>
            )}
        </span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void submitAnswer("I don't know", true)}
            disabled={submitting}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Skip / I don&apos;t know
          </button>
          <button
            type="submit"
            disabled={submitting || !answer.trim()}
            className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
          >
            {submitting ? "Evaluating…" : "Submit answer"}
          </button>
        </div>
      </div>
    </form>
  );
}
