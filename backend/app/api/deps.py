"""Shared FastAPI dependencies.

The app factory stores the settings, repository, and engine on ``app.state`` so
tests can inject fakes without touching the environment.
"""

from __future__ import annotations

from fastapi import Request

from app.ai.interviewer import InterviewEngine
from app.core.config import Settings
from app.db.repository import InterviewRepository


def get_app_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_repository(request: Request) -> InterviewRepository:
    return request.app.state.repository


def get_engine(request: Request) -> InterviewEngine:
    return request.app.state.engine
