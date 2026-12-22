"use client";

import { useEffect, useState } from "react";

import {
  authConfigured,
  getSupabase,
  signOut as supabaseSignOut,
} from "@/lib/supabase";
import { api } from "@/lib/api";

export type Role = "admin" | "candidate";

export interface AuthState {
  /** True when the Supabase URL + anon key are configured. */
  configured: boolean;
  /** True while the initial session is being restored. */
  loading: boolean;
  email: string | null;
  userId: string | null;
  /** Backend-verified role; null when signed out or auth is disabled. */
  role: Role | null;
  /** The invited session id, when the signed-in user is a candidate. */
  sessionId: string | null;
  signOut: () => Promise<void>;
}

interface IdentitySetters {
  setLoading: (value: boolean) => void;
  setEmail: (value: string | null) => void;
  setUserId: (value: string | null) => void;
  setRole: (value: Role | null) => void;
  setSessionId: (value: string | null) => void;
}

function clearIdentity(setters: IdentitySetters) {
  setters.setEmail(null);
  setters.setUserId(null);
  setters.setRole(null);
  setters.setSessionId(null);
}

async function applySession(
  accessToken: string | null,
  isActive: () => boolean,
  setters: IdentitySetters,
) {
  if (!accessToken) {
    if (isActive()) {
      setters.setRole(null);
      setters.setSessionId(null);
    }
    return;
  }
  try {
    const me = await api.me(accessToken);
    if (isActive()) {
      setters.setRole(me.role);
      setters.setSessionId(me.session_id);
    }
  } catch {
    if (isActive()) {
      setters.setRole(null);
      setters.setSessionId(null);
    }
  }
}

function subscribeToAuth(
  client: NonNullable<ReturnType<typeof getSupabase>>,
  setters: IdentitySetters,
): () => void {
  let active = true;
  const isActive = () => active;

  // Session restore must never leave the gate stuck on "Checking…".
  // getSession can reject on storage/network errors; either way, flip
  // loading off and let the sign-in panel take over.
  async function bootstrap() {
    try {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (!active) return;
      setters.setEmail(data.session?.user.email ?? null);
      setters.setUserId(data.session?.user.id ?? null);
      await applySession(data.session?.access_token ?? null, isActive, setters);
    } catch (error) {
      console.error("Session restore failed", error);
      if (active) {
        clearIdentity(setters);
      }
    } finally {
      if (active) {
        setters.setLoading(false);
      }
    }
  }

  void bootstrap();
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    if (!active) return;
    setters.setEmail(session?.user.email ?? null);
    setters.setUserId(session?.user.id ?? null);
    setters.setLoading(true);
    void applySession(session?.access_token ?? null, isActive, setters).finally(
      () => {
        if (active) setters.setLoading(false);
      },
    );
  });

  return () => {
    active = false;
    data.subscription.unsubscribe();
  };
}

export function useAuthProvider(): AuthState {
  const [loading, setLoading] = useState(authConfigured);
  const [email, setEmail] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  // When Supabase Auth is not configured, the backend is running in
  // AUTH_DISABLED mode and exposes a local admin, so resolve the role
  // immediately. With Supabase, keep it null until /api/me answers.
  const [role, setRole] = useState<Role | null>(authConfigured ? null : "admin");
  const [sessionId, setSessionId] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    return subscribeToAuth(supabase, {
      setLoading,
      setEmail,
      setUserId,
      setRole,
      setSessionId,
    });
  }, []);

  async function signOut() {
    await supabaseSignOut();
    setEmail(null);
    setUserId(null);
    setRole(null);
    setSessionId(null);
  }

  return {
    configured: authConfigured,
    loading,
    email,
    userId,
    role,
    sessionId,
    signOut,
  };
}
