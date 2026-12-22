export function ActiveInterviewError({
  answerError,
  failedAnswer,
  failedSkip,
  submitting,
  submitAnswer,
}: {
  answerError: string;
  failedAnswer: string | null;
  failedSkip: boolean;
  submitting: boolean;
  submitAnswer: (text: string, skip?: boolean) => Promise<void>;
}) {
  return (
    <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
      <p>{answerError}</p>
      {failedAnswer && (
        <button
          type="button"
          onClick={() => void submitAnswer(failedAnswer, failedSkip)}
          disabled={submitting}
          className="mt-2 rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-red-100 disabled:opacity-60 dark:border-red-800 dark:hover:bg-red-900"
        >
          Retry
        </button>
      )}
    </div>
  );
}
