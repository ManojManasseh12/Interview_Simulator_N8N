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
    readonly code?: string,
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
    let errorCode: string | undefined;
    try {
      const body = (await response.json()) as {
        detail?: string | { message?: string; code?: string };
      };
      if (typeof body.detail === "string") {
        detail = body.detail;
      } else if (body.detail) {
        detail = body.detail.message ?? detail;
        errorCode = body.detail.code;
      }
    } catch {
      // Non-JSON error body; keep the status text.
    }
    throw new ApiError(
      `${response.status} ${detail}`,
      response.status,
      errorCode,
    );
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
  /** Present on backends that support optional voice input. */
  voice?: {
    stt_mode: "auto" | "browser" | "server";
    server_available: boolean;
    /** Provider names for the consent notice; never includes keys. */
    providers?: string[];
    max_seconds: number;
    max_bytes: number;
    /** Live WebSocket transcription capability (key is never exposed). */
    streaming?: {
      enabled: boolean;
      provider: string | null;
      sample_rate: number;
      max_seconds: number;
      max_frame_bytes: number;
    };
  };
}

export interface SessionSummary {
  session_id: string;
  job_title: string;
  seniority: Seniority;
  status: string;
  turns: number;
  max_turns?: number;
  score?: number | null;
  recommendation?: string | null;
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
  skip?: boolean;
}

export interface TranscriptionResult {
  text: string;
  provider: string;
}

export interface VoiceTicketInfo {
  ticket: string;
  expires_in: number;
  sample_rate: number;
  max_seconds: number;
  max_frame_bytes: number;
}

/** Build the voice WebSocket URL. The ticket is sent in the first message. */
export function voiceSocketUrl(): string {
  const websocketBase = API_BASE_URL.replace(/^http/, "ws");
  return `${websocketBase}/ws/voice`;
}

export interface ScoringAnchors {
  score_1: string;
  score_3: string;
  score_5: string;
}

export interface Competency {
  name: string;
  weight: number;
  anchors?: ScoringAnchors;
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
  score?: number;
  decision?: Decision;
  off_topic?: boolean;
  no_answer: boolean;
  skipped: boolean;
  why_note?: string;
  strengths?: string;
  gaps?: string;
  evidence?: string;
  rationale?: string;
  evidence_verified?: boolean;
  low_confidence?: boolean;
}

export function isEvidence(turn: Pick<TurnLog, "skipped" | "no_answer">): boolean {
  return !turn.skipped && !turn.no_answer;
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
  anchors?: ScoringAnchors;
  verified_turns?: number;
  low_confidence?: boolean;
}

export interface CompetencyEvidence {
  competency: string;
  turn_number: number;
  score: number;
  quote: string;
  rationale?: string;
  evidence_verified?: boolean;
  low_confidence?: boolean;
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
  candidate_name?: string;
  interview_date?: string | null;
  competencies: CompetencyScore[];
  overall_score: number | null;
  summary: string;
  recommendation: Recommendation;
  strengths: string[];
  gaps: string[];
  competency_count: number;
  assessed_count: number;
  skipped_competencies: string[];
  no_usable_answer_competencies: string[];
  not_assessed: string[];
  ended_early: boolean;
  ended_early_reason?: string;
  evidence: CompetencyEvidence[];
  low_confidence_competencies?: string[];
  verified_evidence_turns?: number;
  scored_turns?: number;
  notes?: string[];
  critical_weaknesses?: string[];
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

  listSessions: (
    token?: string | null,
    params?: {
      q?: string;
      status?: string;
      limit?: number;
      offset?: number;
    },
  ) => {
    const search = new URLSearchParams();
    if (params?.q) search.set("q", params.q);
    if (params?.status) search.set("status", params.status);
    if (params?.limit != null) search.set("limit", String(params.limit));
    if (params?.offset != null) search.set("offset", String(params.offset));
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return request<SessionSummary[]>(`/api/sessions${suffix}`, undefined, token);
  },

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

  submitAnswer: (
    sessionId: string,
    answer: string,
    token?: string | null,
    skip = false,
  ) =>
    request<TurnResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/answers`,
      {
        method: "POST",
        body: JSON.stringify({ answer, skip } satisfies AnswerCreate),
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

  /**
   * Mint a single-use ticket for the live voice WebSocket. The provider key
   * stays on the backend; only this short-lived ticket reaches the browser.
   */
  createVoiceTicket: (sessionId: string, token?: string | null) =>
    request<VoiceTicketInfo>(
      `/api/sessions/${encodeURIComponent(sessionId)}/voice-ticket`,
      { method: "POST" },
      token,
    ),

  /**
   * Send a short audio clip to the backend for server-side transcription.
   *
   * Used when the browser has no Web Speech API (notably Firefox). The text is
   * only returned to the caller; it is never submitted automatically.
   */
  transcribe: async (
    sessionId: string,
    audio: Blob,
    token?: string | null,
    durationMs?: number,
  ): Promise<TranscriptionResult> => {
    const form = new FormData();
    const filename = audio.type.includes("mp4")
      ? "answer.m4a"
      : audio.type.includes("ogg")
        ? "answer.ogg"
        : audio.type.includes("wav")
          ? "answer.wav"
          : audio.type.includes("mpeg")
            ? "answer.mp3"
            : "answer.webm";
    form.append("audio", audio, filename);
    if (durationMs !== undefined) {
      form.append("duration_ms", String(Math.max(0, Math.round(durationMs))));
    }

    const response = await fetch(
      `${API_BASE_URL}/api/sessions/${encodeURIComponent(sessionId)}/transcribe`,
      {
        method: "POST",
        // Never set Content-Type: the browser adds the multipart boundary.
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: form,
        cache: "no-store",
      },
    );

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

    return (await response.json()) as TranscriptionResult;
  },
};
