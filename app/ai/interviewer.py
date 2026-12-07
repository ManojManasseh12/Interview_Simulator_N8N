"""The adaptive interview engine — the LLM-inference core of the project.

Flow for every candidate answer:

    evaluate answer  ->  decide next step  ->  apply hard rules  ->  next question

The engine is backend-agnostic: the CLI and Streamlit both drive this class.
When ``INTERVIEW_BACKEND=n8n`` the UI can instead call the n8n webhook, but the
logic here stays the reference implementation and the local fallback.
"""

from __future__ import annotations

import logging
import uuid

from pydantic import ValidationError

from app.ai.llm import ClaudeClient, LLMError
from app.ai.prompts import render_setup_prompt, render_turn_prompt
from app.ai.rules import apply_rules
from app.ai.schemas import (
    Competency,
    Decision,
    InterviewState,
    Seniority,
    SessionSetup,
    TurnLogEntry,
    TurnResult,
)
from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

_FALLBACK_COMPETENCIES = [
    "Problem solving",
    "Communication",
    "Technical depth",
    "Collaboration",
]


class InterviewError(RuntimeError):
    """Raised when the interview engine cannot produce a usable next step."""


class InterviewEngine:
    """Creates sessions and advances them one answer at a time."""

    def __init__(
        self,
        client: ClaudeClient | None = None,
        settings: Settings | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.client = client or ClaudeClient(self.settings)

    # ── session setup (Workflow A equivalent) ─────────────────
    def create_session(
        self,
        *,
        job_title: str,
        job_description: str,
        seniority: str | Seniority = Seniority.mid,
        session_id: str | None = None,
    ) -> InterviewState:
        if isinstance(seniority, str):
            try:
                seniority = Seniority(seniority.strip().lower())
            except ValueError as exc:
                raise InterviewError(
                    f"Invalid seniority {seniority!r}; use junior, mid or senior."
                ) from exc

        prompt = render_setup_prompt(
            job_title=job_title,
            job_description=job_description,
            seniority=seniority.value,
        )
        try:
            data = self.client.json_object(
                system=prompt,
                messages=[
                    {"role": "user", "content": "Return the setup JSON now."}
                ],
                max_tokens=1500,
                temperature=0.4,
            )
        except LLMError as exc:
            raise InterviewError(f"Could not create interview session: {exc}") from exc

        competencies = self._parse_competencies(data.get("competencies"))
        first_question = str(
            data.get("first_question") or "Tell me about your experience relevant to this role."
        ).strip()

        session = SessionSetup(
            session_id=session_id or self._new_session_id(),
            job_title=job_title.strip(),
            job_description=job_description.strip(),
            seniority=seniority,
            competencies=competencies,
            first_question=first_question,
        )
        logger.info(
            "Created session %s for %r (%s) with %d competencies",
            session.session_id,
            session.job_title,
            session.seniority.value,
            len(competencies),
        )
        return InterviewState(session=session, current_question=first_question)

    # ── one turn (Workflow B equivalent) ──────────────────────
    def submit_answer(self, state: InterviewState, answer: str) -> InterviewState:
        """Evaluate ``answer`` and advance the state by one turn."""
        if state.completed:
            raise InterviewError("This interview is already complete.")

        clean_answer = answer.strip() or "(no answer given)"
        result = self._evaluate_turn(state, clean_answer)
        outcome = apply_rules(result, state, self.settings)
        result = outcome.result
        for note in outcome.notes:
            logger.info("Rule override (turn %d): %s", state.turn_number, note)

        entry = TurnLogEntry(
            turn_number=state.turn_number,
            competency=result.evaluation.competency,
            question=state.current_question,
            answer=clean_answer,
            score=result.evaluation.score,
            decision=result.decision,
            off_topic=result.off_topic,
            why_note=result.why_note,
            strengths=result.evaluation.strengths,
            gaps=result.evaluation.gaps,
        )
        state.history.append(entry)
        state.completed = result.interview_complete

        if not state.completed:
            state.current_question = result.next_question
            state.current_competency = self._next_competency(state, result, entry)

        logger.info(
            "Turn %d [%s] score=%d decision=%s complete=%s",
            entry.turn_number,
            entry.competency,
            entry.score,
            entry.decision,
            state.completed,
        )
        return state

    # ── internals ─────────────────────────────────────────────
    def _evaluate_turn(self, state: InterviewState, answer: str) -> TurnResult:
        current = state.current_competency
        probes = state.probes_on(current) if current else 0
        prompt = render_turn_prompt(
            session=state.session,
            current_question=state.current_question,
            current_competency=current,
            turn_number=state.turn_number,
            scores_so_far=state.scores_by_competency(),
            untouched=state.untouched_competencies(),
            probes_on_current=probes,
            history=state.history,
            candidate_answer=answer,
            min_turns=self.settings.min_turns,
            max_turns=self.settings.max_turns,
        )
        try:
            data = self.client.json_object(
                system=prompt,
                messages=[
                    {
                        "role": "user",
                        "content": "Evaluate the latest answer and return this turn's JSON.",
                    }
                ],
                max_tokens=1200,
                temperature=0.5,
            )
        except LLMError as exc:
            raise InterviewError(f"Could not evaluate the answer: {exc}") from exc

        try:
            return TurnResult.model_validate(data)
        except ValidationError as exc:
            raise InterviewError(f"Claude returned an invalid turn payload: {exc}") from exc

    @staticmethod
    def _next_competency(
        state: InterviewState, result: TurnResult, entry: TurnLogEntry
    ) -> str:
        if result.decision == Decision.advance:
            untouched = state.untouched_competencies()
            return untouched[0] if untouched else ""
        return entry.competency

    @staticmethod
    def _parse_competencies(raw: object) -> list[Competency]:
        competencies: list[Competency] = []
        if isinstance(raw, list):
            for item in raw[:6]:
                try:
                    competencies.append(Competency.model_validate(item))
                except ValidationError:
                    continue
        # Guarantee the report has something to score against.
        index = 0
        while len(competencies) < 4:
            name = _FALLBACK_COMPETENCIES[index % len(_FALLBACK_COMPETENCIES)]
            if all(c.name.lower() != name.lower() for c in competencies):
                competencies.append(Competency(name=name, weight=2))
            index += 1
            if index > 10:  # defensive: never loop forever
                break
        return competencies

    @staticmethod
    def _new_session_id() -> str:
        return f"INT-{uuid.uuid4().hex[:6].upper()}"
