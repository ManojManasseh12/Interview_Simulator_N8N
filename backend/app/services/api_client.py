"""Typed HTTP client for the FastAPI backend.

Used by the Streamlit UI when ``INTERVIEW_BACKEND=api``. The client is also a
convenient way to script the API from Python::

    client = InterviewApiClient(base_url="http://localhost:8000")
    state, turn = client.create_session(...)
    state, turn = client.submit_answer(state.session.session_id, "My answer")
    report = client.get_report(state.session.session_id)
"""

from __future__ import annotations

from typing import Any

import httpx

from app.ai.schemas import InterviewReport, InterviewState, TurnLogEntry
from app.core.config import Settings, get_settings


class ApiError(RuntimeError):
    """Raised when the backend is unreachable or returns an error response."""

    def __init__(self, message: str, *, status_code: int | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code


class InterviewApiClient:
    def __init__(
        self,
        base_url: str | None = None,
        token: str | None = None,
        timeout: float | None = None,
        settings: Settings | None = None,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        settings = settings or get_settings()
        self.base_url = (base_url or settings.api_base_url).strip().rstrip("/")
        self.token = (token if token is not None else settings.api_token).strip()
        headers = {"Accept": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        self._client = httpx.Client(
            base_url=self.base_url,
            timeout=timeout if timeout is not None else settings.api_timeout_seconds,
            headers=headers,
            transport=transport,
        )

    # ── plumbing ─────────────────────────────────────────────
    def close(self) -> None:
        self._client.close()

    def _request(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        try:
            response = self._client.request(method, path, **kwargs)
        except httpx.HTTPError as exc:
            raise ApiError(f"Could not reach the interview API at {self.base_url}: {exc}") from exc
        if response.status_code >= 400:
            try:
                detail = response.json().get("detail", response.text)
            except ValueError:
                detail = response.text
            raise ApiError(
                f"API error {response.status_code}: {detail}",
                status_code=response.status_code,
            )
        return response

    # ── endpoints ────────────────────────────────────────────
    def health(self) -> dict[str, Any]:
        return self._request("GET", "/api/health").json()

    def create_session(
        self,
        *,
        job_title: str,
        job_description: str,
        seniority: str = "mid",
    ) -> InterviewState:
        data = self._request(
            "POST",
            "/api/sessions",
            json={
                "job_title": job_title,
                "job_description": job_description,
                "seniority": seniority,
            },
        ).json()
        return InterviewState.model_validate(data)

    def get_session(self, session_id: str) -> InterviewState:
        data = self._request("GET", f"/api/sessions/{session_id}").json()
        return InterviewState.model_validate(data)

    def submit_answer(
        self, session_id: str, answer: str
    ) -> tuple[InterviewState, TurnLogEntry]:
        data = self._request(
            "POST",
            f"/api/sessions/{session_id}/answers",
            json={"answer": answer},
        ).json()
        return (
            InterviewState.model_validate(data["state"]),
            TurnLogEntry.model_validate(data["turn"]),
        )

    def get_report(self, session_id: str) -> InterviewReport:
        data = self._request("GET", f"/api/sessions/{session_id}/report").json()
        return InterviewReport.model_validate(data)

    def get_report_pdf(self, session_id: str) -> bytes:
        return self._request("GET", f"/api/sessions/{session_id}/report.pdf").content

    def list_sessions(self) -> list[dict[str, Any]]:
        return self._request("GET", "/api/sessions").json()

    def delete_session(self, session_id: str) -> None:
        self._request("DELETE", f"/api/sessions/{session_id}")
