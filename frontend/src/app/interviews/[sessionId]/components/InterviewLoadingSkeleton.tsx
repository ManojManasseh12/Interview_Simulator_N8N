import { Skeleton } from "@/components/Skeleton";

export function InterviewLoadingSkeleton() {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mx-auto w-full max-w-6xl flex-1 px-6 pb-16 pt-8"
    >
      <span className="sr-only">Loading interview…</span>
      <div aria-hidden="true">
        <Skeleton className="h-3 w-44" />
        <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-3">
            <Skeleton className="h-2.5 w-24" />
            <Skeleton className="h-8 w-64 max-w-full" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-24 rounded-full" />
            </div>
          </div>
          <Skeleton className="h-9 w-28" />
        </div>
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_290px]">
          <div className="space-y-4">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-2xl" />
            <Skeleton className="h-12 w-full rounded-xl" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-56 w-full rounded-2xl" />
            <Skeleton className="h-32 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    </main>
  );
}
