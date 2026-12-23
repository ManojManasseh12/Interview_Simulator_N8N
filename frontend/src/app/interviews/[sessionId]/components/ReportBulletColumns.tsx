import type { InterviewReport } from "@/lib/api";

function ReportBullets({
  title,
  items,
  tone,
  marker,
}: {
  title: string;
  items: string[];
  tone: "emerald" | "amber";
  marker: string;
}) {
  const titleClass =
    tone === "emerald"
      ? "text-emerald-700 dark:text-emerald-400"
      : "text-amber-700 dark:text-amber-400";
  const markerClass =
    tone === "emerald"
      ? "text-emerald-600 dark:text-emerald-400"
      : "text-amber-600 dark:text-amber-400";
  return (
    <div>
      <h3 className={`text-[10px] font-semibold uppercase tracking-[0.18em] ${titleClass}`}>
        {title}
      </h3>
      <ul className="mt-2 space-y-1.5 text-sm leading-6 text-slate-600 dark:text-slate-400">
        {items.length > 0 ? (
          items.map((item) => (
            <li key={item} className="flex gap-2">
              <span className={markerClass}>{marker}</span>
              {item}
            </li>
          ))
        ) : (
          <li>—</li>
        )}
      </ul>
    </div>
  );
}

export function ReportBulletColumns({ report }: { report: InterviewReport }) {
  const notes = report.notes ?? [];
  return (
    <>
      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        <ReportBullets
          title="Strengths"
          items={report.strengths}
          tone="emerald"
          marker="+"
        />
        <ReportBullets title="Gaps" items={report.gaps} tone="amber" marker="−" />
      </div>
      {notes.length > 0 && (
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900/50">
          <h3 className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
            Additional notes
          </h3>
          <ul className="mt-2 space-y-1.5 text-sm leading-6 text-slate-600 dark:text-slate-400">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
