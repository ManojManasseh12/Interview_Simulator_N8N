/**
 * Typed client for the FastAPI backend.
 *
 * Server components can call `api.*` directly. Client components should use
 * the same functions; set `NEXT_PUBLIC_API_BASE_URL` so the browser knows the
 * backend origin.
 */

const RAW_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  process.env.API_BASE_URL ??
  "http://127.0.0.1:8000";

export const API_BASE_URL = RAW_BASE_URL.replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!response.ok) {
    let detail = response.statusText;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // Non-JSON error body; keep the status text.
    }
    throw new ApiError(`${response.status} ${detail}`, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export type Seniority = "junior" | "mid" | "senior";

export interface Health {
  ok: boolean;
  service: string;
  database: string;
  auth_disabled: boolean;
  langsmith: { enabled: boolean; project: string | null };
  rules: {
    min_turns: number;
    max_turns: number;
    max_probes_per_competency: number;
  };
}

export interface SessionSummary {
  session_id: string;
  job_title: string;
  seniority: Seniority;
  status: string;
  turns: number;
  updated_at: string | null;
}

export interface SessionCreate {
  job_title: string;
  job_description: string;
  seniority: Seniority;
}

export interface AnswerCreate {
  answer: string;
}

export interface TurnResponse {
  state: Record<string, unknown>;
  turn: Record<string, unknown>;
  completed: boolean;
  next_question: string;
}

export const api = {
  health: () => request<Health>("/api/health"),

  listSessions: () => request<SessionSummary[]>("/api/sessions"),

  getSession: (sessionId: string) =>
    request<Record<string, unknown>>(
      `/api/sessions/${encodeURIComponent(sessionId)}`,
    ),

  createSession: (body: SessionCreate) =>
    request<Record<string, unknown>>("/api/sessions", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  submitAnswer: (sessionId: string, answer: string) =>
    request<TurnResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/answers`,
      {
        method: "POST",
        body: JSON.stringify({ answer } satisfies AnswerCreate),
      },
    ),

  getReport: (sessionId: string) =>
    request<Record<string, unknown>>(
      `/api/sessions/${encodeURIComponent(sessionId)}/report`,
    ),

  reportPdfUrl: (sessionId: string) =>
    `${API_BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/report.pdf`,

  deleteSession: (sessionId: string) =>
    request<void>(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    }),
};
