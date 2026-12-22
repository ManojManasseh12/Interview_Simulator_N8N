import { Skeleton } from "@/components/Skeleton";

export function ReportLoadingSkeleton() {
  return (
    <section
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-950"
    >
      <span className="sr-only">Building your competency report…</span>
      <div aria-hidden="true">
        <div className="flex flex-wrap items-center gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div className="space-y-2">
            <Skeleton className="h-2.5 w-24" />
            <Skeleton className="h-10 w-28" />
          </div>
          <Skeleton className="h-8 w-28 rounded-full" />
        </div>
        <div className="mt-5 space-y-4">
          {[0, 1, 2].map((row) => (
            <div key={row} className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                <Skeleton className="h-4 w-40 max-w-[60%]" />
                <Skeleton className="h-4 w-10" />
              </div>
              <Skeleton className="h-2 w-full rounded-full" />
            </div>
          ))}
        </div>
        <Skeleton className="mt-6 h-3 w-64 max-w-full" />
      </div>
    </section>
  );
}
