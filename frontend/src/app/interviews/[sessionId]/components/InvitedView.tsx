import type { CandidateProfileInput } from "@/lib/api";
import { Eyebrow } from "@/components/ui";
import { ExpiredInvitePanel } from "./ExpiredInvitePanel";
import { PreInterviewForm } from "./PreInterviewForm";

export function InvitedView({
  inviteExpired,
  inviteExpiry,
  starting,
  startError,
  onStart,
}: {
  inviteExpired: boolean;
  inviteExpiry: string | null;
  starting: boolean;
  startError: string | null;
  onStart: (profile: CandidateProfileInput) => Promise<void>;
}) {
  return (
    <div className="mx-auto max-w-3xl">
      <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <Eyebrow>Competencies being assessed</Eyebrow>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
          Cuewise tailors the competency list for this role once you submit
          your profile, so the questions can reflect your experience.
        </p>
      </section>
      {inviteExpired ? (
        <ExpiredInvitePanel expiresAt={inviteExpiry} />
      ) : (
        <PreInterviewForm
          expiresAt={inviteExpiry}
          starting={starting}
          error={startError}
          onSubmit={(profile) => void onStart(profile)}
        />
      )}
    </div>
  );
}
