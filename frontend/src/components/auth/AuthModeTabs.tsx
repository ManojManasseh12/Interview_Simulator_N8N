export function AuthModeTabs({
  mode,
  onSwitch,
}: {
  mode: "signin" | "signup";
  onSwitch: (mode: "signin" | "signup") => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Authentication mode"
      className="mt-6 grid grid-cols-2 gap-2"
    >
      {(
        [
          ["signin", "Sign In"],
          ["signup", "Create Account"],
        ] as const
      ).map(([value, label]) => {
        const active = mode === value;
        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSwitch(value)}
            className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
              active
                ? "border-indigo-100 bg-indigo-50 text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/50 dark:text-indigo-300"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
