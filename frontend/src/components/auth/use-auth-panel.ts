"use client";

import { useState, type FormEvent } from "react";

import { getSupabase, sendMagicLink, signIn, signUp } from "@/lib/supabase";

type AuthMode = "signin" | "signup";

async function authenticate(
  mode: AuthMode,
  email: string,
  password: string,
): Promise<string | null> {
  return mode === "signin"
    ? signIn(email.trim(), password)
    : signUp(email.trim(), password);
}

export function useAuthPanel() {
  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  /** Google sign-in: redirects to Google, then back to this origin (which
   * must be allow-listed in the Supabase project's URL Configuration). The
   * AuthProvider picks the session up on return. */
  async function handleGoogle() {
    const supabase = getSupabase();
    if (!supabase) return;
    setError(null);
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (oauthError) setError(oauthError.message);
  }

  async function handleMagicLink() {
    if (!email.trim()) {
      setError("Enter your email first, then request a sign-in link.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const failure = await sendMagicLink(email.trim());
      if (failure) {
        setError(failure);
        return;
      }
      setInfo(
        "Check your inbox. The link signs you in and brings you back to the app.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfo(null);

    if (!email.trim() || password.length < 6) {
      setError("Enter an email and a password of at least 6 characters.");
      return;
    }

    setBusy(true);
    try {
      const failure = await authenticate(mode, email, password);
      if (failure) {
        setError(failure);
        return;
      }
      // Sign-up with "Confirm email" OFF signs the user straight in; with it
      // ON the user must click the emailed link, so show a notice.
      if (mode === "signup") {
        setInfo(
          "Account created. If email confirmation is enabled, click the link in your inbox — otherwise you are already signed in.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: AuthMode) {
    setMode(next);
    setError(null);
    setInfo(null);
  }

  return {
    mode,
    email,
    setEmail,
    password,
    setPassword,
    busy,
    error,
    info,
    handleGoogle,
    handleMagicLink,
    handleSubmit,
    switchMode,
  };
}
