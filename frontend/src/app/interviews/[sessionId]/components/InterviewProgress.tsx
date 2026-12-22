export function InterviewProgress({
  answered,
  turnNumber,
  totalTurns,
  progress,
}: {
  answered: number;
  turnNumber: number;
  totalTurns: number;
  progress: number;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-slate-700 dark:text-slate-300">
          Turn {turnNumber} of about {totalTurns}
        </span>
        <span className="text-slate-500">{answered} answered</span>
      </div>
      <div
        role="progressbar"
        aria-label="Interview progress"
        aria-valuemin={0}
        aria-valuemax={totalTurns}
        aria-valuenow={answered}
        aria-valuetext={`${answered} of ${totalTurns} answers complete`}
        className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
      >
        <div
          aria-hidden="true"
          className="h-2 rounded-full bg-indigo-600 transition-all"
          style={{ width: `${progress}%` }}
        />
      </div>
    </section>
  );
}
