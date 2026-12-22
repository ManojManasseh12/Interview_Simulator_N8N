"use client";

import { useCallback, useEffect, useState } from "react";

import {
  api,
  type InterviewReport,
  type InterviewSession,
} from "@/lib/api";
import { friendlyMessage } from "@/lib/errors";
import { getAccessToken } from "@/lib/supabase";

function useMaxTurnsRule() {
  const [maxTurnsRule, setMaxTurnsRule] = useState(10);

  useEffect(() => {
    let cancelled = false;
    void api
      .health()
      .then((health) => {
        if (!cancelled && health.rules?.max_turns > 0) {
          setMaxTurnsRule(health.rules.max_turns);
        }
      })
      .catch(() => {
        // Keep the default turn budget when /api/health is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return maxTurnsRule;
}

export function useInterviewData({
  sessionId,
  canManage,
  session,
  setSession,
  setAnswer,
}: {
  sessionId: string;
  canManage: boolean;
  session: InterviewSession | null;
  setSession: (session: InterviewSession) => void;
  setAnswer: (value: string) => void;
}) {
  const [report, setReport] = useState<InterviewReport | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);
  // Captured once when the session loads, so invite-expiry checks never call
  // Date.now() during render.
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const maxTurnsRule = useMaxTurnsRule();

  const loadReport = useCallback(async (id: string) => {
    setReportError(null);
    try {
      const token = await getAccessToken();
      setReport(await api.getReport(id, token));
    } catch (err) {
      setReportError(
        friendlyMessage(err, "We couldn't build the report. Please retry."),
      );
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoadError(null);
      try {
        const token = await getAccessToken();
        const data = await api.getSession(sessionId, token);
        if (cancelled) return;
        setSession(data);
        setLoadedAt(Date.now());
        if (!data.completed) {
          try {
            setAnswer(
              window.localStorage.getItem(
                `interview-draft:${sessionId}:${data.history.length}`,
              ) ?? "",
            );
          } catch {
            setAnswer("");
          }
        }
        if (data.completed && canManage) void loadReport(sessionId);
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            friendlyMessage(err, "We couldn't load this interview."),
          );
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [sessionId, loadReport, canManage, setSession, setAnswer]);

  return {
    session,
    report,
    loadError,
    reportError,
    maxTurnsRule,
    loadedAt,
    loadReport,
  };
}
