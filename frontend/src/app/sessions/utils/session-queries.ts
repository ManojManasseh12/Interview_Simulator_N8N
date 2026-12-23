import { api, type SessionSummary } from "@/lib/api";
import { getAccessToken } from "@/lib/supabase";

export const PAGE_SIZE = 20;

export interface SessionPage {
  page: SessionSummary[];
  hasMore: boolean;
}

export async function fetchSessionPage({
  query,
  status,
  offset,
}: {
  query: string;
  status: string;
  offset: number;
}): Promise<SessionPage> {
  const token = await getAccessToken();
  const data = await api.listSessions(token, {
    q: query || undefined,
    status: status || undefined,
    limit: PAGE_SIZE + 1,
    offset,
  });
  return {
    page: data.slice(0, PAGE_SIZE),
    hasMore: data.length > PAGE_SIZE,
  };
}

export async function deleteSessionById(sessionId: string): Promise<void> {
  const token = await getAccessToken();
  await api.deleteSession(sessionId, token);
}
