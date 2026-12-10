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

async function request<T>(
  path: string,
  init?: RequestInit,
  token?: string | null,
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
  /** "supabase" | "jwt" | "disabled" (older backends omit this). */
  auth?: string;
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
  candidate_name?: string;
  candidate_email?: string;
  updated_at: string | null;
}

export interface SessionCreate {
  job_title: string;
  job_description: string;
  seniority: Seniority;
}

export interface CandidateProfileInput {
  current_role: string;
  years_experience: number | null;
  key_skills: string[];
  bio: string;
  consent: boolean;
}

export interface Me {
  email: string | null;
  role: "admin" | "candidate";
  session_id: string | null;
}

export interface AnswerCreate {
  answer: string;
}

export interface Competency {
  name: string;
  weight: number;
}

export interface SessionSetup {
  session_id: string;
  job_title: string;
  job_description: string;
  seniority: Seniority;
  competencies: Competency[];
  first_question: string;
  status: string;
  candidate_name?: string;
  candidate_email?: string;
  invite_expires_at?: string | null;
}

export type Decision = "probe" | "advance" | "escalate" | "redirect";

export interface TurnLog {
  turn_number: number;
  competency: string;
  question: string;
  answer: string;
  score: number;
  decision: Decision;
  off_topic: boolean;
  no_answer: boolean;
  why_note: string;
  strengths: string;
  gaps: string;
}

export interface InterviewSession {
  session: SessionSetup;
  current_question: string;
  current_competency: string;
  history: TurnLog[];
  completed: boolean;
}

export interface CompetencyScore {
  competency: string;
  average: number;
  turns: number;
  weight: number;
}

export interface CompetencyEvidence {
  competency: string;
  turn_number: number;
  score: number;
  quote: string;
}

export type Recommendation =
  | "strong-hire"
  | "hire"
  | "maybe"
  | "no-hire"
  | "inconclusive";

export interface InterviewReport {
  session_id: string;
  job_title: string;
  seniority: Seniority;
  total_turns: number;
  competencies: CompetencyScore[];
  overall_score: number;
  summary: string;
  recommendation: Recommendation;
  strengths: string[];
  gaps: string[];
  competency_count: number;
  assessed_count: number;
  not_assessed: string[];
  ended_early: boolean;
  evidence: CompetencyEvidence[];
  model: string;
}

export interface TurnResponse {
  state: InterviewSession;
  turn: TurnLog;
  completed: boolean;
  next_question: string;
}

export const api = {
  health: () => request<Health>("/api/health"),

  me: (token?: string | null) => request<Me>("/api/me", undefined, token),

  listSessions: (token?: string | null) =>
    request<SessionSummary[]>("/api/sessions", undefined, token),

  getSession: (sessionId: string, token?: string | null) =>
    request<InterviewSession>(
      `/api/sessions/${encodeURIComponent(sessionId)}`,
      undefined,
      token,
    ),

  createSession: (body: SessionCreate, token?: string | null) =>
    request<InterviewSession>(
      "/api/sessions",
      {
        method: "POST",
        body: JSON.stringify(body),
      },
      token,
    ),

  startSession: (
    sessionId: string,
    profile: CandidateProfileInput,
    token?: string | null,
  ) =>
    request<InterviewSession>(
      `/api/sessions/${encodeURIComponent(sessionId)}/start`,
      {
        method: "POST",
        body: JSON.stringify(profile),
      },
      token,
    ),

  submitAnswer: (sessionId: string, answer: string, token?: string | null) =>
    request<TurnResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/answers`,
      {
        method: "POST",
        body: JSON.stringify({ answer } satisfies AnswerCreate),
      },
      token,
    ),

  getReport: (sessionId: string, token?: string | null) =>
    request<InterviewReport>(
      `/api/sessions/${encodeURIComponent(sessionId)}/report`,
      undefined,
      token,
    ),

  reportPdfUrl: (sessionId: string) =>
    `${API_BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/report.pdf`,

  /** Fetch the PDF with the bearer token so protected reports work. */
  fetchReportPdf: async (
    sessionId: string,
    token?: string | null,
  ): Promise<Blob> => {
    const response = await fetch(
      `${API_BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/report.pdf`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        cache: "no-store",
      },
    );
    if (!response.ok) {
      throw new ApiError(`${response.status} ${response.statusText}`, response.status);
    }
    return response.blob();
  },

  deleteSession: (sessionId: string, token?: string | null) =>
    request<void>(
      `/api/sessions/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" },
      token,
    ),
};
