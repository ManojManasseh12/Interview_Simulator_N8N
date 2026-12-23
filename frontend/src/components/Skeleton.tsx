export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`shimmer rounded-lg bg-slate-200/80 dark:bg-slate-800/80 ${className}`}
    />
  );
}
