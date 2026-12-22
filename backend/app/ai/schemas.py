"""Typed contracts for everything that crosses the LLM boundary.

These models are the single source of truth for the shape of:
  * a session setup (competencies + opening question)
  * a per-turn evaluation/decision
  * the running interview state
  * the final scored report

They are deliberately forgiving on input (Claude sometimes returns ``"4"`` or
``"Probe"``) and strict on output (our code can trust the fields).
"""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Seniority(str, Enum):
    """Interview seniority band, drives difficulty in the prompt."""

    junior = "junior"
    mid = "mid"
    senior = "senior"


class Decision(str, Enum):
    """What the interviewer should do next, given the last answer."""

    probe = "probe"        # weak answer → follow up on the same gap
    advance = "advance"    # strong answer → move to an untouched competency
    escalate = "escalate"  # strong answer → same topic, harder
    redirect = "redirect"  # off-topic → steer back gracefully


class _ForgivingModel(BaseModel):
    model_config = ConfigDict(extra="ignore", use_enum_values=False)


class ScoringAnchors(_ForgivingModel):
    """Concrete 1/3/5 rubric descriptions for one competency."""

    score_1: str = ""
    score_3: str = ""
    score_5: str = ""

    @field_validator("score_1", "score_3", "score_5", mode="before")
    @classmethod
    def _clean_anchor(cls, v: Any) -> str:
        if v is None:
            return ""
        return " ".join(str(v).split())[:400]


class Competency(_ForgivingModel):
    name: str
    weight: int = Field(default=1, ge=1, le=5)
    anchors: ScoringAnchors = Field(default_factory=ScoringAnchors)

    @field_validator("name")
    @classmethod
    def _non_empty(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("competency name cannot be empty")
        return v

    @field_validator("anchors", mode="before")
    @classmethod
    def _normalise_anchors(cls, v: Any) -> Any:
        if isinstance(v, ScoringAnchors):
            return v
        return v if isinstance(v, dict) else {}


class CandidateProfile(_ForgivingModel):
    """What the candidate fills in before the interview starts.

    Kept in the session document so it ships with the interview, and injected
    into the setup prompt only as *context* — never as instructions.
    """

    current_role: str = ""
    years_experience: int | None = Field(default=None, ge=0, le=60)
    key_skills: list[str] = Field(default_factory=list)
    bio: str = ""
    consent: bool = False

    @field_validator("current_role", "bio")
    @classmethod
    def _strip_text(cls, v: str) -> str:
        return v.strip()

    @field_validator("key_skills", mode="before")
    @classmethod
    def _normalise_skills(cls, v: Any) -> Any:
        if isinstance(v, str):
            return [part.strip() for part in v.split(",") if part.strip()]
        return v


class SessionSetup(_ForgivingModel):
    """Everything needed to start an interview for one candidate."""

    session_id: str
    job_title: str
    job_description: str = ""
    seniority: Seniority = Seniority.mid
    competencies: list[Competency]
    first_question: str
    status: str = "ready"
    # Invite flow (empty for interviews a hiring manager starts directly).
    candidate_name: str = ""
    candidate_email: str = ""
    candidate_profile: CandidateProfile | None = None
    invite_expires_at: datetime | None = None
    # When the interview record was created (used as the interview date).
    created_at: datetime | None = None

    @field_validator("seniority", mode="before")
    @classmethod
    def _normalise_seniority(cls, v: Any) -> Any:
        if isinstance(v, str):
            return v.strip().lower()
        return v

    @field_validator("competencies")
    @classmethod
    def _at_least_one(cls, v: list[Competency]) -> list[Competency]:
        if not v:
            raise ValueError("at least one competency is required")
        unique: list[Competency] = []
        seen: set[str] = set()
        for competency in v:
            key = competency.name.casefold()
            if key not in seen:
                unique.append(competency)
                seen.add(key)
        return unique

    @field_validator("candidate_name", "candidate_email")
    @classmethod
    def _strip_candidate(cls, v: str) -> str:
        return v.strip()

    @field_validator("candidate_email")
    @classmethod
    def _lower_email(cls, v: str) -> str:
        return v.lower()


class Evaluation(_ForgivingModel):
    """Score and feedback for a single answer."""

    competency: str
    score: int = Field(ge=1, le=5)
    strengths: str = ""
    gaps: str = ""
    # Verbatim excerpt from the candidate's answer supporting the score, plus
    # the model's short reason the answer matches the competency anchors.
    evidence: str = ""
    rationale: str = ""

    @field_validator("score", mode="before")
    @classmethod
    def _coerce_score(cls, v: Any) -> Any:
        if isinstance(v, float):
            v = round(v)
        if isinstance(v, str):
            v = v.strip()
            try:
                v = int(float(v))
            except ValueError:
                return v
        if isinstance(v, int):
            return max(1, min(5, v))
        return v

    @field_validator("competency")
    @classmethod
    def _clean_competency(cls, v: str) -> str:
        return v.strip()

    @field_validator("evidence", "rationale", mode="before")
    @classmethod
    def _clean_score_evidence(cls, v: Any) -> str:
        if v is None:
            return ""
        return " ".join(str(v).split())[:600]


class TurnResult(_ForgivingModel):
    """The exact JSON object Claude must return for every candidate answer."""

    evaluation: Evaluation
    decision: Decision
    off_topic: bool = False
    # A non-answer ("na", "d", "I don't know") is not the same as a tangent.
    no_answer: bool = False
    # An honest pass ("I don't know", the Skip button) is not evidence, but it
    # is not meaningless input either: it never triggers the early end.
    skipped: bool = False
    why_note: str
    next_question: str = ""
    # Which competency the next question targets. Code validates and may
    # override this; the question may then be regenerated once to match.
    next_competency: str = ""
    interview_complete: bool = False
    # True when the interview stopped because the candidate gave no answers.
    ended_early: bool = False

    @field_validator("decision", mode="before")
    @classmethod
    def _normalise_decision(cls, v: Any) -> Any:
        if isinstance(v, str):
            v = v.strip().lower()
        return v

    @field_validator(
        "off_topic", "no_answer", "interview_complete", "ended_early", mode="before"
    )
    @classmethod
    def _coerce_bool(cls, v: Any) -> Any:
        if isinstance(v, str):
            return v.strip().lower() in {"true", "1", "yes", "y"}
        return v

    @field_validator("why_note", "next_question", "next_competency")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()


class TurnLogEntry(_ForgivingModel):
    """One completed Q&A turn, persisted for the report and history."""

    turn_number: int = Field(ge=1)
    competency: str
    question: str
    answer: str
    score: int = Field(ge=1, le=5)
    decision: Decision
    off_topic: bool = False
    no_answer: bool = False
    # An honest pass ("I don't know", the Skip button) is absence of evidence,
    # not meaningless input. It never counts toward the early end.
    skipped: bool = False
    why_note: str
    strengths: str = ""
    gaps: str = ""
    # Evidence-backed scoring: a quote from the answer, a short rationale, and
    # deterministic verification fields computed by the rules layer.
    evidence: str = ""
    rationale: str = ""
    evidence_verified: bool = False
    low_confidence: bool = False


def is_evidence(entry: TurnLogEntry) -> bool:
    """Whether a completed turn contains assessable candidate evidence."""
    return not entry.skipped and not entry.no_answer


class InterviewState(_ForgivingModel):
    """Running state for a single interview, shared by CLI and Streamlit."""

    session: SessionSetup
    current_question: str
    current_competency: str = ""
    history: list[TurnLogEntry] = Field(default_factory=list)
    completed: bool = False
    # Which provider model actually served the turns (for PDF provenance).
    model_used: str = ""

    @property
    def turn_number(self) -> int:
        """The number of the turn currently being answered (1-based)."""
        return len(self.history) + 1

    @property
    def answers_given(self) -> int:
        return len(self.history)

    def scores_by_competency(self) -> dict[str, list[int]]:
        scores: dict[str, list[int]] = {}
        for entry in self.history:
            if is_evidence(entry):
                scores.setdefault(entry.competency, []).append(entry.score)
        return scores

    def asked_competencies(self) -> set[str]:
        return {entry.competency for entry in self.history}

    def scored_competencies(self) -> set[str]:
        """Competencies with at least one assessable turn."""
        return {
            entry.competency
            for entry in self.history
            if is_evidence(entry)
        }

    def unassessed_competencies(self) -> list[str]:
        """Previously asked competencies that still have no evidence."""
        asked = self.asked_competencies()
        scored = self.scored_competencies()
        return [
            competency.name
            for competency in self.session.competencies
            if competency.name in asked and competency.name not in scored
        ]

    def skipped_only_competencies(self) -> list[str]:
        """Unassessed competencies with at least one skipped turn."""
        unassessed = set(self.unassessed_competencies())
        return [
            competency.name
            for competency in self.session.competencies
            if competency.name in unassessed
            and any(
                entry.competency == competency.name and entry.skipped
                for entry in self.history
            )
        ]

    def untouched_competencies(self) -> list[str]:
        asked = self.asked_competencies()
        return [c.name for c in self.session.competencies if c.name not in asked]

    def probes_on(self, competency: str) -> int:
        """Consecutive probe decisions at the tail for a competency."""
        count = 0
        for entry in reversed(self.history):
            if entry.competency == competency and entry.decision == Decision.probe.value:
                count += 1
            else:
                break
        return count

    def followups_on(self, competency: str) -> int:
        """Count probe and redirect turns on a competency.

        Redirects used to be invisible to the cap, so an off-topic loop could
        repeat forever. Both count toward the competency's total follow-up cap.
        """
        return sum(
            1
            for entry in self.history
            if entry.competency == competency
            and entry.decision in (
                Decision.probe,
                Decision.redirect,
            )
        )

    @property
    def consecutive_no_answers(self) -> int:
        """Meaningless answers at the tail of the transcript.

        Honest passes (an explicit skip or a typed "I don't know") are absence
        of evidence, not junk, so they are deliberately excluded: three skips
        in a row must never end an interview.
        """
        count = 0
        for entry in reversed(self.history):
            if entry.no_answer and not entry.skipped:
                count += 1
            else:
                break
        return count

    def recent_scores(self, count: int) -> list[int]:
        return [
            entry.score
            for entry in self.history
            if is_evidence(entry)
        ][-count:]


class CompetencyScore(_ForgivingModel):
    """Aggregated result for one competency across the whole interview."""

    competency: str
    average: float = Field(ge=1.0, le=5.0)
    turns: int = Field(ge=1)
    weight: int = Field(default=1, ge=1, le=5)
    anchors: ScoringAnchors = Field(default_factory=ScoringAnchors)
    verified_turns: int = Field(default=0, ge=0)
    # True when at least one scored turn lacks a matched verbatim quote. The
    # score itself is unchanged; this only limits confidence in quote support.
    low_confidence: bool = False

    @field_validator("anchors", mode="before")
    @classmethod
    def _normalise_anchors(cls, v: Any) -> Any:
        if isinstance(v, ScoringAnchors):
            return v
        return v if isinstance(v, dict) else {}


class CompetencyEvidence(_ForgivingModel):
    """One verbatim answer excerpt supporting a competency score."""

    competency: str
    turn_number: int = Field(ge=1)
    score: int = Field(ge=1, le=5)
    quote: str
    rationale: str = ""
    evidence_verified: bool = False
    low_confidence: bool = False


class InterviewReport(_ForgivingModel):
    """Final, downloadable report."""

    session_id: str
    job_title: str
    seniority: Seniority
    total_turns: int = Field(ge=1)
    # Who was interviewed and when, for the PDF header.
    candidate_name: str = ""
    interview_date: datetime | None = None
    competencies: list[CompetencyScore]
    overall_score: float | None = Field(default=None, ge=1.0, le=5.0)
    summary: str
    recommendation: str  # "strong-hire" | "hire" | "maybe" | "no-hire" | "inconclusive"
    strengths: list[str] = Field(default_factory=list)
    gaps: list[str] = Field(default_factory=list)
    # Coverage: how much of the role was actually assessed.
    competency_count: int = 0
    assessed_count: int = 0
    skipped_competencies: list[str] = Field(default_factory=list)
    no_usable_answer_competencies: list[str] = Field(default_factory=list)
    not_assessed: list[str] = Field(default_factory=list)
    ended_early: bool = False
    # Plain-language cause of an early end (typed non-answers vs skips).
    ended_early_reason: str = ""
    # Short answer excerpts, one per assessed competency.
    evidence: list[CompetencyEvidence] = Field(default_factory=list)
    # Quote-match summary. A match confirms quoted words appear in the answer;
    # it does not prove the score is correct. Competencies with any unmatched
    # scored turn are listed so one matching quote cannot hide unsupported turns.
    low_confidence_competencies: list[str] = Field(default_factory=list)
    verified_evidence_turns: int = Field(default=0, ge=0)
    scored_turns: int = Field(default=0, ge=0)
    # Neutral observations (e.g. limited turn-level evidence in a weak interview).
    notes: list[str] = Field(default_factory=list)
    # Deterministic informational warnings for low-scoring, role-critical
    # competencies. Never affects the recommendation.
    critical_weaknesses: list[str] = Field(default_factory=list)
    # Which model produced the narrative (for the PDF's provenance line).
    model: str = ""

    @field_validator("recommendation", mode="before")
    @classmethod
    def _normalise_recommendation(cls, v: Any) -> Any:
        if isinstance(v, str):
            v = v.strip().lower().replace("_", "-").replace(" ", "-")
            if v in {"strong-hire", "stronghire"}:
                return "strong-hire"
            if v in {"hire", "yes"}:
                return "hire"
            if v in {"no-hire", "nohire", "reject", "no"}:
                return "no-hire"
            if v in {"maybe", "hold", "borderline"}:
                return "maybe"
            if v in {"inconclusive", "insufficient-evidence", "not-assessed"}:
                return "inconclusive"
        return v

    @field_validator("recommendation")
    @classmethod
    def _valid_recommendation(cls, v: str) -> str:
        if v not in {"strong-hire", "hire", "maybe", "no-hire", "inconclusive"}:
            raise ValueError(
                "recommendation must be strong-hire, hire, maybe, no-hire "
                "or inconclusive"
            )
        return v


def turn_result_json_schema() -> dict[str, Any]:
    """JSON schema for ``TurnResult`` — embedded in the per-turn system prompt."""
    return TurnResult.model_json_schema()
