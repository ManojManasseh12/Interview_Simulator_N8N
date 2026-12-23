export function ProductPreview() {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-5 shadow-2xl backdrop-blur">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-indigo-200">
          Live interview
        </span>
        <span className="rounded-full border border-white/15 px-2.5 py-1 text-[10px] font-semibold text-slate-300">
          Turn 4 of 9
        </span>
      </div>
      <p className="mt-4 text-base font-medium leading-7 text-white">
        “How would you keep a rate limiter correct when several API instances
        share the same counter?”
      </p>
      <div className="mt-4 rounded-xl border border-white/10 bg-slate-950/50 p-3.5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-600 dark:text-slate-400">
          Candidate answer
        </p>
        <p className="mt-1.5 text-xs leading-5 text-slate-300">
          “I’d use Redis with an atomic token-bucket script, and key it per
          tenant so one noisy client can’t drain everyone else.”
        </p>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 text-[10px] font-semibold">
        <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-emerald-300">
          API design · 4.0
        </span>
        <span className="rounded-lg bg-white/5 px-2.5 py-1.5 text-slate-300">
          Evidence quoted
        </span>
      </div>
      <div className="mt-3 flex gap-1.5" aria-hidden="true">
        {[38, 62, 48, 84, 55, 72, 44, 66, 52].map((height, index) => (
          <span
            key={index}
            className="w-full rounded-sm bg-indigo-400/70"
            style={{ height: `${height / 4}px` }}
          />
        ))}
      </div>
    </div>
  );
}
