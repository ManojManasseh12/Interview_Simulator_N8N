/**
 * Display rules shared by the report, the session list and the PDF.
 *
 * Numbers are always rounded to one decimal in the UI so the screen and the
 * downloaded report can never disagree.
 */

import type { ScoringAnchors } from "@/lib/api";

const RECOMMENDATION_LABELS: Record<string, string> = {
  "strong-hire": "Strong hire",
  hire: "Hire",
  maybe: "Maybe",
  "no-hire": "No hire",
  inconclusive: "Inconclusive",
};

const RECOMMENDATION_CLASSES: Record<string, string> = {
  "strong-hire": "bg-emerald-600 text-white",
  hire: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10 dark:bg-emerald-950/40 dark:text-emerald-300",
  maybe:
    "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/10 dark:bg-amber-950/40 dark:text-amber-300",
  "no-hire":
    "bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/10 dark:bg-red-950/40 dark:text-red-300",
  inconclusive:
    "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-600/10 dark:bg-slate-800 dark:text-slate-200",
};

export function recommendationLabel(value: string | null | undefined): string {
  if (!value) return "—";
  return RECOMMENDATION_LABELS[value] ?? value.replace(/-/g, " ");
}

export function recommendationClass(value: string | null | undefined): string {
  return (
    (value ? RECOMMENDATION_CLASSES[value] : undefined) ??
    "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-600/10 dark:bg-slate-800 dark:text-slate-300"
  );
}

/** 1–2 is red, 3 amber, 4–5 green. */
export function scoreBand(score: number): "low" | "mid" | "high" {
  if (score >= 4) return "high";
  if (score >= 3) return "mid";
  return "low";
}

export function scoreClass(score: number): string {
  const band = scoreBand(score);
  if (band === "high") {
    return "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10 dark:bg-emerald-950/40 dark:text-emerald-300";
  }
  if (band === "mid") {
    return "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/10 dark:bg-amber-950/40 dark:text-amber-300";
  }
  return "bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/10 dark:bg-red-950/40 dark:text-red-300";
}

export function barClass(score: number): string {
  const band = scoreBand(score);
  if (band === "high") return "bg-emerald-500";
  if (band === "mid") return "bg-amber-500";
  return "bg-red-500";
}

export function tickClass(score: number): string {
  const band = scoreBand(score);
  if (band === "high") return "text-emerald-700 dark:text-emerald-400";
  if (band === "mid") return "text-amber-700 dark:text-amber-400";
  return "text-red-700 dark:text-red-400";
}

/** The one rounding rule: one decimal, on screen and in the PDF. */
export function formatScore(score: number): string {
  return score.toFixed(1);
}

export function turnsLabel(turns: number, max?: number): string {
  const noun = turns === 1 && max === undefined ? "turn" : "turns";
  if (max === undefined) return `${turns} ${noun}`;
  return `${turns} / ${max} turns`;
}

export function candidateLabel(
  name?: string | null,
  email?: string | null,
): string {
  const trimmed = (name ?? "").trim();
  if (trimmed) return trimmed;
  const address = (email ?? "").trim();
  return address || "Not invited";
}

export function hasScoringAnchors(
  anchors?: Partial<ScoringAnchors> | null,
): anchors is ScoringAnchors {
  return Boolean(
    anchors &&
      ((anchors.score_1 ?? "").trim() ||
        (anchors.score_3 ?? "").trim() ||
        (anchors.score_5 ?? "").trim()),
  );
}

export function evidenceLabel(verified?: boolean | null): string {
  return verified ? "Verbatim quote matched" : "No verbatim quote match";
}

export function quoteMatchLabel(
  verifiedTurns?: number | null,
  turns?: number | null,
): string {
  const verified = verifiedTurns ?? 0;
  const total = turns ?? 0;
  if (total <= 0) return "No scored turns";
  if (verified <= 0) return `No quote match (0/${total})`;
  if (verified < total) return `Partial quote match (${verified}/${total})`;
  return `Quote matched (${verified}/${total})`;
}

export function evidenceClass(verified?: boolean | null): string {
  return verified
    ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10 dark:bg-emerald-950/40 dark:text-emerald-300"
    : "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/10 dark:bg-amber-950/40 dark:text-amber-300";
}
