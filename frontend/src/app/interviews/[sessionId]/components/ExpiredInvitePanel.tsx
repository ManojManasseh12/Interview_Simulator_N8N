import Link from "next/link";

export function ExpiredInvitePanel({ expiresAt }: { expiresAt: string | null }) {
  const label = (() => {
    if (!expiresAt) return null;
    const date = new Date(expiresAt);
    return Number.isNaN(date.getTime()) ? null : date.toLocaleString();
  })();

  return (
    <section
      role="alert"
      className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-6 dark:border-amber-900/60 dark:bg-amber-950/40"
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-700 dark:text-amber-400">
        Invitation expired
      </p>
      <h2 className="mt-2 text-xl font-semibold tracking-tight text-amber-950 dark:text-amber-100">
        This invitation can no longer be started
      </h2>
      <p className="mt-2 text-sm leading-6 text-amber-900 dark:text-amber-200">
        {label
          ? `This invite expired on ${label}.`
          : "This invite has expired."}{" "}
        Ask the hiring manager to send a new invitation, or open your sessions
        page if you already started.
      </p>
      <Link
        href="/sessions"
        className="mt-5 inline-block rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-800 dark:bg-transparent dark:text-amber-100 dark:hover:bg-amber-900/50"
      >
        Go to my sessions
      </Link>
    </section>
  );
}
