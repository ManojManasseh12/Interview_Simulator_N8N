"""HTTP client for the n8n Cloud webhooks.

The Streamlit app calls these when ``INTERVIEW_BACKEND=n8n``. The payloads match
the "Build …" / "Parse …" Code nodes in ``n8n/workflow_*.json`` exactly, so the
JSON exported from n8n and this client stay in sync.
"""

from __future__ import annotations

import logging
from typing import Any

import requests

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)


class N8NError(RuntimeError):
    """Raised when an n8n webhook cannot be reached or returns an error."""


class N8NClient:
    """Small typed wrapper around ``requests`` for the three webhooks."""

    def __init__(
        self,
        settings: Settings | None = None,
        http: requests.Session | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self._http = http or requests.Session()

    # ── transport ─────────────────────────────────────────────
    def _post(self, url: str, payload: dict[str, Any]) -> dict[str, Any]:
        try:
            response = self._http.post(
                url,
                json=payload,
                timeout=self.settings.n8n_timeout_seconds,
            )
            response.raise_for_status()
            data = response.json()
        except requests.RequestException as exc:
            raise N8NError(f"n8n POST failed ({url}): {exc}") from exc
        except ValueError as exc:
            raise N8NError(f"n8n returned non-JSON from {url}") from exc
        return self._unwrap(data, url)

    def _get(self, url: str, params: dict[str, Any]) -> dict[str, Any]:
        try:
            response = self._http.get(
                url,
                params=params,
                timeout=self.settings.n8n_timeout_seconds,
            )
            response.raise_for_status()
            data = response.json()
        except requests.RequestException as exc:
            raise N8NError(f"n8n GET failed ({url}): {exc}") from exc
        except ValueError as exc:
            raise N8NError(f"n8n returned non-JSON from {url}") from exc
        return self._unwrap(data, url)

    @staticmethod
    def _unwrap(data: Any, url: str) -> dict[str, Any]:
        if isinstance(data, list):
            data = data[0] if data else {}
        if not isinstance(data, dict):
            raise N8NError(f"Unexpected n8n response shape from {url}: {type(data).__name__}")
        if data.get("error"):
            raise N8NError(str(data["error"]))
        return data

    # ── public API ────────────────────────────────────────────
    def create_session(
        self,
        *,
        job_title: str,
        job_description: str,
        seniority: str,
        candidate_name: str = "",
    ) -> dict[str, Any]:
        """Create a session via Workflow A (normally triggered by the n8n form)."""
        return self._post(
            self.settings.setup_webhook_url,
            {
                "job_title": job_title,
                "job_description": job_description,
                "seniority": seniority,
                "candidate_name": candidate_name,
            },
        )

    def get_session(self, session_id: str) -> dict[str, Any]:
        """Fetch the stored session setup by id."""
        return self._get(
            self.settings.session_webhook_url,
            {"session_id": session_id},
        )

    def submit_answer(
        self,
        *,
        session_id: str,
        turn_number: int,
        current_question: str,
        current_competency: str,
        history: list[dict[str, Any]],
        candidate_answer: str,
    ) -> dict[str, Any]:
        """Evaluate one answer via Workflow B and return the next turn."""
        return self._post(
            self.settings.turn_webhook_url,
            {
                "session_id": session_id,
                "turn_number": turn_number,
                "current_question": current_question,
                "current_competency": current_competency,
                "history": history,
                "candidate_answer": candidate_answer,
            },
        )

    def notify_completion(
        self,
        *,
        session_id: str,
        job_title: str,
        candidate_name: str,
        candidate_email: str,
        report_url: str,
    ) -> dict[str, Any]:
        """Tell n8n an interview finished so it can email the hiring manager.

        Intentionally excludes scores and answers: the email links to the
        authenticated report instead of leaking an assessment.
        """
        url = self.settings.notify_webhook_url
        if not url:
            raise N8NError("N8N_BASE_URL is not configured")
        return self._post(
            url,
            {
                "session_id": session_id,
                "job_title": job_title,
                "candidate_name": candidate_name,
                "candidate_email": candidate_email,
                "report_url": report_url,
            },
        )
