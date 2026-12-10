"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { useAuth } from "@/components/auth-provider";

/**
 * Candidates should land on their interview, not on the hiring-manager
 * overview. This is presentation only; every API call re-checks the role.
 */
export function CandidateRedirect() {
  const { role, sessionId } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (role === "candidate" && sessionId) {
      router.replace(`/interviews/${encodeURIComponent(sessionId)}`);
    }
  }, [role, sessionId, router]);

  return null;
}
