import type { InterviewSession } from "@/lib/api";

export function deriveInterviewView(
  session: InterviewSession | null,
  maxTurnsRule: number,
  loadedAt: number | null,
) {
  const invited = session?.session.status === "invited";
  const endedEarly = session?.session.status === "ended_early";
  const inviteExpiry = session?.session.invite_expires_at ?? null;
  const inviteExpiryTime = inviteExpiry
    ? new Date(inviteExpiry).getTime()
    : Number.NaN;
  const inviteExpired =
    Boolean(invited) &&
    loadedAt !== null &&
    Number.isFinite(inviteExpiryTime) &&
    inviteExpiryTime <= loadedAt;
  const lastTurn =
    session && session.history.length > 0
      ? session.history[session.history.length - 1]
      : null;
  const totalTurns = session
    ? Math.max(maxTurnsRule, 2 * session.session.competencies.length)
    : 0;
  const turnNumber = session ? session.history.length + 1 : 1;
  const progress = session
    ? Math.min(
        100,
        Math.round((session.history.length / totalTurns) * 100),
      )
    : 0;

  return {
    invited,
    endedEarly,
    inviteExpiry,
    inviteExpired,
    lastTurn,
    totalTurns,
    turnNumber,
    progress,
  };
}
