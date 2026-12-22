import type {
  CompletionPresentation,
  CompletionTone,
} from "../utils/interview-completion";

const TONE_CLASSES: Record<
  CompletionTone,
  { container: string; eyebrow: string; heading: string; description: string }
> = {
  amber: {
    container:
      "border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/40",
    eyebrow: "text-amber-700 dark:text-amber-400",
    heading: "text-amber-900 dark:text-amber-100",
    description: "text-amber-800 dark:text-amber-200",
  },
  green: {
    container:
      "border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/40",
    eyebrow: "text-emerald-700 dark:text-emerald-400",
    heading: "text-emerald-900 dark:text-emerald-100",
    description: "text-emerald-800 dark:text-emerald-200",
  },
  red: {
    container:
      "border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/40",
    eyebrow: "text-red-700 dark:text-red-400",
    heading: "text-red-900 dark:text-red-100",
    description: "text-red-800 dark:text-red-200",
  },
  slate: {
    container:
      "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60",
    eyebrow: "text-slate-600 dark:text-slate-400",
    heading: "text-slate-900 dark:text-slate-100",
    description: "text-slate-700 dark:text-slate-300",
  },
};

export function CompletionStatusBanner({
  presentation,
}: {
  presentation: CompletionPresentation;
}) {
  const toneClasses = TONE_CLASSES[presentation.tone];
  return (
    <section
      role="status"
      aria-live="polite"
      className={`mt-6 rounded-2xl border px-6 py-5 ${
        toneClasses.container
      }`}
    >
      <p className={`text-[10px] font-semibold uppercase tracking-[0.2em] ${toneClasses.eyebrow}`}>
        {presentation.eyebrow}
      </p>
      <h2 className={`mt-1 text-xl font-semibold tracking-tight ${toneClasses.heading}`}>
        {presentation.heading}
      </h2>
      <p className={`mt-1 text-sm ${toneClasses.description}`}>
        {presentation.description}
      </p>
    </section>
  );
}
