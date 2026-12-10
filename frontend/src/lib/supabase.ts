/**
 * Supabase Auth client (UI side only).
 *
 * The URL and anon key are public by design — they ship in the browser
 * bundle. Every security check happens in the FastAPI backend
 * (`backend/app/core/auth.py`), which validates the JWT against the
 * project's JWKS. This module never verifies tokens and holds no secrets.
 *
 * When the `NEXT_PUBLIC_SUPABASE_AUTH_*` variables are missing the client
 * is null and the app runs as before (auth disabled, backend open locally).
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const AUTH_URL = (
  process.env.NEXT_PUBLIC_SUPABASE_AUTH_URL ?? ""
).replace(/\/+$/, "");
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_AUTH_ANON_KEY ?? "";

export const authConfigured = Boolean(AUTH_URL && ANON_KEY);

let client: SupabaseClient | null = null;

/** Lazily create the browser client so server rendering never touches it. */
export function getSupabase(): SupabaseClient | null {
  if (!authConfigured) return null;
  if (!client) {
    client = createClient(AUTH_URL, ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return client;
}

/** The access token for API calls, or null when signed out / auth off. */
export async function getAccessToken(): Promise<string | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Authorization header map for fetch calls (empty when auth is off). */
export async function authHeaders(): Promise<Record<string, string>> {
  const token = await getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function signIn(
  email: string,
  password: string,
): Promise<string | null> {
  const supabase = getSupabase();
  if (!supabase) return "Authentication is not configured.";
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  return error ? error.message : null;
}

export async function signUp(
  email: string,
  password: string,
): Promise<string | null> {
  const supabase = getSupabase();
  if (!supabase) return "Authentication is not configured.";
  const { error } = await supabase.auth.signUp({ email, password });
  return error ? error.message : null;
}

/**
 * Email a passwordless sign-in link. Used for invited candidates; hiring
 * managers can keep using a password or Google.
 */
export async function sendMagicLink(email: string): Promise<string | null> {
  const supabase = getSupabase();
  if (!supabase) return "Authentication is not configured.";
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${window.location.origin}/auth/confirm`,
    },
  });
  return error ? error.message : null;
}

export async function signOut(): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;
  await supabase.auth.signOut();
}
