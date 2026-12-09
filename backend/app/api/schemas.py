"""Request/response models for the FastAPI backend."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class SessionCreate(BaseModel):
    job_title: str = Field(min_length=1, max_length=255)
    job_description: str = Field(min_length=1)
    seniority: Literal["junior", "mid", "senior"] = "mid"


class AnswerCreate(BaseModel):
    answer: str = Field(min_length=1, max_length=10_000)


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
    updated_at: str | None = None
