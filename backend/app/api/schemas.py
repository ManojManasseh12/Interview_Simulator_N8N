"""Request/response models for the FastAPI backend."""

from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class SessionCreate(BaseModel):
    job_title: str = Field(min_length=1, max_length=255)
    job_description: str = Field(min_length=1)
    seniority: Literal["junior", "mid", "senior"] = "mid"


class InviteCreate(BaseModel):
    """Payload n8n posts to ``/api/invites`` after the hiring-manager form."""

    job_title: str = Field(min_length=1, max_length=255)
    job_description: str = Field(min_length=1, max_length=20_000)
    seniority: Literal["junior", "mid", "senior"] = "mid"
    candidate_name: str = Field(default="", max_length=255)
    candidate_email: str = Field(min_length=3, max_length=320)
    expires_in_days: int | None = Field(default=None, ge=1, le=90)

    @field_validator("candidate_email")
    @classmethod
    def _valid_email(cls, v: str) -> str:
        email = v.strip().lower()
        if not _EMAIL_RE.match(email):
            raise ValueError("candidate_email must be a valid email address")
        return email

    @field_validator("candidate_name")
    @classmethod
    def _strip_name(cls, v: str) -> str:
        return v.strip()


class InviteResponse(BaseModel):
    session_id: str
    status: str
    candidate_email: str
    invite_url: str
    expires_at: str


class ProfileCreate(BaseModel):
    """The candidate's pre-interview form."""

    current_role: str = Field(default="", max_length=255)
    years_experience: int | None = Field(default=None, ge=0, le=60)
    key_skills: list[str] = Field(default_factory=list, max_length=30)
    bio: str = Field(default="", max_length=5_000)
    consent: bool = False

    @field_validator("current_role", "bio")
    @classmethod
    def _strip_text(cls, v: str) -> str:
        return v.strip()

    @field_validator("key_skills", mode="before")
    @classmethod
    def _skills_from_string(cls, v: Any) -> Any:
        if isinstance(v, str):
            return [part.strip() for part in v.split(",") if part.strip()]
        return v

    @field_validator("key_skills")
    @classmethod
    def _clean_skills(cls, v: list[str]) -> list[str]:
        return [skill.strip()[:80] for skill in v if skill.strip()]


class AnswerCreate(BaseModel):
    answer: str = Field(default="", max_length=10_000)
    skip: bool = False

    @model_validator(mode="after")
    def _require_answer_unless_skipping(self) -> "AnswerCreate":
        if not self.skip and not self.answer:
            raise ValueError("answer is required unless skip is true")
        return self


class TurnResponse(BaseModel):
    state: dict[str, Any]
    turn: dict[str, Any]
    completed: bool
    next_question: str


class SessionSummary(BaseModel):
    session_id: str
    job_title: str
    seniority: str
    status: str
    turns: int
    max_turns: int
    score: float | None = None
    recommendation: str | None = None
    candidate_name: str = ""
    candidate_email: str = ""
    updated_at: str | None = None
