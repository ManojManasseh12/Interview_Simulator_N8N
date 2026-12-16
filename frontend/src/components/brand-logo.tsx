import Link from "next/link";

/** The Cuewise logo mark. The SVG is theme-neutral, so it works on light and dark. */
export function CuewiseMark({
  className = "h-9 w-9",
}: {
  className?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/logo-mark.svg"
      alt="Cuewise"
      width={40}
      height={40}
      className={className}
    />
  );
}

export function CuewiseLogo({ className }: { className?: string }) {
  return (
    <span className={`flex items-center gap-2.5 ${className ?? ""}`}>
      <CuewiseMark className="h-9 w-9" />
      <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
        Cuewise
      </span>
    </span>
  );
}

export function BrandLink({ sublabel }: { sublabel?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Link
        href="/"
        className="flex shrink-0 items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-200 dark:focus-visible:ring-indigo-900"
        aria-label="Cuewise home"
      >
        <CuewiseMark className="h-9 w-9" />
        <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Cuewise
        </span>
      </Link>
      {sublabel ? (
        <span className="hidden truncate text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-600 sm:block dark:text-slate-400">
          {sublabel}
        </span>
      ) : null}
    </div>
  );
}
