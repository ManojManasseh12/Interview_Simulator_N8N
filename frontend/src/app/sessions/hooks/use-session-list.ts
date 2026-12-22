"use client";

import { useCallback, useEffect, useState } from "react";

import type { SessionSummary } from "@/lib/api";
import { fetchSessionPage } from "../utils/session-queries";

function useLoadMoreSessions({
  sessions,
  setSessions,
  activeQuery,
  statusFilter,
  hasMore,
  setHasMore,
}: {
  sessions: SessionSummary[] | null;
  setSessions: (
    update: (current: SessionSummary[] | null) => SessionSummary[] | null,
  ) => void;
  activeQuery: string;
  statusFilter: string;
  hasMore: boolean;
  setHasMore: (value: boolean) => void;
}) {
  const [moreError, setMoreError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  async function handleLoadMore() {
    if (!sessions || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setMoreError(null);
    try {
      const result = await fetchSessionPage({
        query: activeQuery,
        status: statusFilter,
        offset: sessions.length,
      });
      setSessions((current) =>
        current ? [...current, ...result.page] : result.page,
      );
      setHasMore(result.hasMore);
    } catch (err) {
      setMoreError(
        err instanceof Error ? err.message : "Could not load more sessions.",
      );
    } finally {
      setLoadingMore(false);
    }
  }

  return { moreError, setMoreError, loadingMore, handleLoadMore };
}

export function useSessionList(role: "admin" | "candidate" | null) {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const { moreError, setMoreError, loadingMore, handleLoadMore } =
    useLoadMoreSessions({
      sessions,
      setSessions,
      activeQuery,
      statusFilter,
      hasMore,
      setHasMore,
    });

  // Debounce typing so each keystroke does not hit the API.
  useEffect(() => {
    const timer = setTimeout(() => setActiveQuery(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (role === "candidate") {
        setSessions([]);
        setHasMore(false);
        return;
      }
      setSessions(null);
      setError(null);
      setMoreError(null);
      try {
        const result = await fetchSessionPage({
          query: activeQuery,
          status: statusFilter,
          offset: 0,
        });
        if (!cancelled) {
          setSessions(result.page);
          setHasMore(result.hasMore);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unknown error");
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [reloadKey, role, activeQuery, statusFilter, setMoreError]);

  const refresh = useCallback(() => {
    setSessions(null);
    setMoreError(null);
    setReloadKey((key) => key + 1);
  }, [setMoreError]);

  const removeSession = useCallback((sessionId: string) => {
    setSessions((current) =>
      current
        ? current.filter((item) => item.session_id !== sessionId)
        : current,
    );
  }, []);

  return {
    sessions,
    error,
    moreError,
    query,
    setQuery,
    activeQuery,
    statusFilter,
    setStatusFilter,
    hasMore,
    loadingMore,
    refresh,
    handleLoadMore,
    removeSession,
  };
}
