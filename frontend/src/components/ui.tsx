import type { ReactNode } from "react";

export function Breadcrumb({ items }: { items: string[] }) {
  return (
    <nav
      aria-label="Breadcrumb"
      className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em]"
    >
      {items.map((item, index) => (
        <span key={`${item}-${index}`} className="flex items-center gap-2">
          {index > 0 && (
            <span className="text-slate-400 dark:text-slate-500">/</span>
          )}
          <span
            className={
              index === 0
                ? "text-indigo-700 dark:text-indigo-300"
                : index === items.length - 1
                  ? "text-slate-600 dark:text-slate-300"
                  : "text-slate-500 dark:text-slate-400"
            }
          >
            {item}
          </span>
        </span>
      ))}
    </nav>
  );
}

export function Eyebrow({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={`text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-700 dark:text-indigo-300 ${className}`}
    >
      {children}
    </p>
  );
}

const STATUS_STYLES: Record<string, string> = {
  invited:
    "bg-amber-50 text-amber-700 ring-amber-600/10 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-400/20",
  in_progress:
    "bg-sky-50 text-sky-700 ring-sky-600/10 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-400/20",
  complete:
    "bg-emerald-50 text-emerald-700 ring-emerald-600/10 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-400/20",
  ended_early:
    "bg-red-50 text-red-700 ring-red-600/10 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-400/20",
  expired:
    "bg-red-50 text-red-700 ring-red-600/10 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-400/20",
};

const STATUS_LABELS: Record<string, string> = {
  invited: "Invited",
  in_progress: "In Progress",
  complete: "Complete",
  ended_early: "Ended Early",
  expired: "Expired",
};

export function StatusBadge({ status }: { status: string }) {
  const style =
    STATUS_STYLES[status] ??
    "bg-slate-100 text-slate-600 ring-slate-600/10 dark:bg-slate-800 dark:text-slate-300";
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${style}`}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function SoftBadge({
  children,
  tone = "indigo",
}: {
  children: ReactNode;
  tone?: "indigo" | "slate" | "green" | "sky";
}) {
  const tones = {
    indigo:
      "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300",
    slate:
      "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    green:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
    sky: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
