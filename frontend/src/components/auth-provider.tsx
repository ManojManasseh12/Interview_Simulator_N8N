"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  authConfigured,
  getSupabase,
  signOut as supabaseSignOut,
} from "@/lib/supabase";
import { api } from "@/lib/api";

type Role = "admin" | "candidate";

interface AuthState {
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

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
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
    const client = supabase;

    let active = true;

    async function applySession(accessToken: string | null) {
      if (!accessToken) {
        if (active) {
          setRole(null);
          setSessionId(null);
        }
        return;
      }
      try {
        const me = await api.me(accessToken);
        if (active) {
          setRole(me.role);
          setSessionId(me.session_id);
        }
      } catch {
        if (active) {
          setRole(null);
          setSessionId(null);
        }
      }
    }

    // Session restore must never leave the gate stuck on "Checking…".
    // getSession can reject on storage/network errors; either way, flip
    // loading off and let the sign-in panel take over.
    async function bootstrap() {
      try {
        const { data, error } = await client.auth.getSession();
        if (error) throw error;
        if (!active) return;
        setEmail(data.session?.user.email ?? null);
        setUserId(data.session?.user.id ?? null);
        await applySession(data.session?.access_token ?? null);
      } catch (error) {
        console.error("Session restore failed", error);
        if (active) {
          setEmail(null);
          setUserId(null);
          setRole(null);
          setSessionId(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void bootstrap();

    const { data } = client.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setEmail(session?.user.email ?? null);
      setUserId(session?.user.id ?? null);
      setLoading(true);
      void applySession(session?.access_token ?? null).finally(() => {
        if (active) setLoading(false);
      });
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  async function signOut() {
    await supabaseSignOut();
    setEmail(null);
    setUserId(null);
    setRole(null);
    setSessionId(null);
  }

  return (
    <AuthContext.Provider
      value={{
        configured: authConfigured,
        loading,
        email,
        userId,
        role,
        sessionId,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside <AuthProvider>");
  }
  return context;
}
