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
from datetime import datetime, timezone

from pydantic import ValidationError

from app.ai.anchors import with_resolved_anchors
from app.ai.graph import (
    build_checkpointer,
    build_interview_graph,
    state_from_payload,
    state_payload,
)
from app.ai.llm import LLMClient, LLMError
from app.ai.prompts import (
    render_question_prompt,
    render_setup_prompt,
    render_turn_prompt,
)
from app.ai.rules import (
    MAX_QUESTION_WORDS,
    question_has_multiple_questions,
    question_too_long,
    truncate_question,
)
from app.ai.schemas import (
    CandidateProfile,
    Competency,
    InterviewState,
    Seniority,
    SessionSetup,
    TurnResult,
)
from app.core.config import Settings, get_settings
from app.observability import configure_tracing, sanitize_for_trace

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
        client: LLMClient | None = None,
        settings: Settings | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        configure_tracing(self.settings)
        self.client = client or LLMClient(self.settings)
        self._checkpointer, self._checkpointer_conn = build_checkpointer(self.settings)
        self._graph = build_interview_graph(
            evaluate_turn=self._evaluate_turn,
            settings=self.settings,
            checkpointer=self._checkpointer,
            write_question=self._write_question,
        )

    @property
    def graph(self):
        """The compiled LangGraph state machine (useful for tests/tracing)."""
        return self._graph

    def close(self) -> None:
        if self._checkpointer_conn is not None:
            try:
                self._checkpointer_conn.close()
            except Exception:
                logger.warning("Could not close the LangGraph checkpointer", exc_info=True)
            self._checkpointer_conn = None

    def delete_checkpoints(self, session_id: str) -> bool:
        """Delete the LangGraph checkpoint history for a session.

        The repository only owns ``sessions``/``turns``/``reports``; the graph
        engine owns its own tables. Call this after deleting a session so its
        interview state does not linger in the checkpoint tables.
        """
        deleter = getattr(self._checkpointer, "delete_thread", None)
        if deleter is None:
            return False
        try:
            deleter(session_id)
            return True
        except Exception:
            logger.warning(
                "Could not delete checkpoints for %s", session_id, exc_info=True
            )
            return False

    # ── session setup (Workflow A equivalent) ─────────────────
    def create_session(
        self,
        *,
        job_title: str,
        job_description: str,
        seniority: str | Seniority = Seniority.mid,
        session_id: str | None = None,
        candidate_name: str = "",
        candidate_email: str = "",
        candidate_profile: CandidateProfile | None = None,
        invite_expires_at: datetime | None = None,
        status: str = "in_progress",
    ) -> InterviewState:
        seniority = self._coerce_seniority(seniority)
        competencies, first_question = self._generate_setup(
            job_title=job_title,
            job_description=job_description,
            seniority=seniority,
            candidate_profile=candidate_profile,
        )

        session = SessionSetup(
            session_id=session_id or self._new_session_id(),
            job_title=job_title.strip(),
            job_description=job_description.strip(),
            seniority=seniority,
            competencies=competencies,
            first_question=first_question,
            status=status,
            candidate_name=candidate_name.strip(),
            candidate_email=candidate_email.strip().lower(),
            candidate_profile=candidate_profile,
            invite_expires_at=invite_expires_at,
            created_at=datetime.now(timezone.utc),
        )
        logger.info(
            "Created session %s for %r (%s) with %d competencies",
            session.session_id,
            session.job_title,
            session.seniority.value,
            len(competencies),
        )
        return InterviewState(
            session=session,
            current_question=first_question,
            current_competency=competencies[0].name,
        )

    def create_invited_session(
        self,
        *,
        job_title: str,
        job_description: str,
        seniority: str | Seniority = Seniority.mid,
        candidate_name: str = "",
        candidate_email: str,
        expires_at: datetime | None = None,
        session_id: str | None = None,
    ) -> InterviewState:
        """Create an unstarted session for an emailed invite.

        Deliberately does **not** call the LLM: the candidate may open the link
        hours later, and the opening question should be generated only after
        the pre-interview profile exists (see :meth:`start_session`).
        """
        seniority = self._coerce_seniority(seniority)
        email = candidate_email.strip().lower()
        if not email:
            raise InterviewError("candidate_email is required to create an invite")

        session = SessionSetup(
            session_id=session_id or self._new_session_id(),
            job_title=job_title.strip(),
            job_description=job_description.strip(),
            seniority=seniority,
            # Placeholder: replaced when the candidate starts.
            competencies=[Competency(name="General", weight=1)],
            first_question="",
            status="invited",
            candidate_name=candidate_name.strip(),
            candidate_email=email,
            invite_expires_at=expires_at,
            created_at=datetime.now(timezone.utc),
        )
        logger.info(
            "Created invited session %s for %s (%r)",
            session.session_id,
            email,
            session.job_title,
        )
        return InterviewState(session=session, current_question="")

    def start_session(
        self, state: InterviewState, profile: CandidateProfile
    ) -> InterviewState:
        """Turn an invited session into a live interview using the profile.

        The setup prompt runs now, not at invite time, so the opening question
        can use the candidate's background. The profile is untrusted text and
        is rendered inside the prompt's data block.
        """
        session = state.session
        if session.status != "invited" and state.current_question:
            raise InterviewError("This interview has already started.")
        if not profile.consent:
            raise InterviewError(
                "Candidate consent is required before the interview starts."
            )

        competencies, first_question = self._generate_setup(
            job_title=session.job_title,
            job_description=session.job_description,
            seniority=session.seniority,
            candidate_profile=profile,
        )
        updated = SessionSetup(
            session_id=session.session_id,
            job_title=session.job_title,
            job_description=session.job_description,
            seniority=session.seniority,
            competencies=competencies,
            first_question=first_question,
            status="in_progress",
            candidate_name=session.candidate_name,
            candidate_email=session.candidate_email,
            candidate_profile=profile,
            invite_expires_at=session.invite_expires_at,
            created_at=session.created_at,
        )
        logger.info(
            "Started invited session %s with %d competencies",
            updated.session_id,
            len(competencies),
        )
        return InterviewState(
            session=updated,
            current_question=first_question,
            current_competency=competencies[0].name if competencies else "",
            history=[],
            completed=False,
        )

    def _generate_setup(
        self,
        *,
        job_title: str,
        job_description: str,
        seniority: Seniority,
        candidate_profile: CandidateProfile | None = None,
    ) -> tuple[list[Competency], str]:
        prompt = render_setup_prompt(
            job_title=job_title,
            job_description=job_description,
            seniority=seniority.value,
            candidate_profile=candidate_profile,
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

        competencies = self._parse_competencies(data.get("competencies"), seniority)
        first_question = str(
            data.get("first_question") or "Tell me about your experience relevant to this role."
        ).strip()
        if question_has_multiple_questions(first_question):
            first_question = (
                f"What is one example of {competencies[0].name.lower()} from your work?"
            )
        if question_too_long(first_question):
            first_question = truncate_question(first_question, MAX_QUESTION_WORDS)
        return competencies, first_question

    @staticmethod
    def _coerce_seniority(value: str | Seniority) -> Seniority:
        if isinstance(value, Seniority):
            return value
        try:
            return Seniority(str(value).strip().lower())
        except ValueError as exc:
            raise InterviewError(
                f"Invalid seniority {value!r}; use junior, mid or senior."
            ) from exc

    # ── one turn (Workflow B equivalent) ──────────────────────
    def submit_answer(
        self, state: InterviewState, answer: str, *, skip: bool = False
    ) -> InterviewState:
        """Evaluate ``answer`` and advance the state by one turn.

        The work is delegated to the LangGraph state machine
        (:mod:`app.ai.graph`), which checkpoints the turn under the session id.
        """
        if state.completed:
            raise InterviewError("This interview is already complete.")

        clean_answer = "I don't know" if skip else answer.strip() or "(no answer given)"
        payload = state_payload(state)
        payload["answer"] = clean_answer
        # The explicit Skip control short-circuits the model. Typed honest
        # passes and meaningless replies are classified by the graph from the
        # text, so a mash reply is not mistaken for a deliberate skip.
        payload["skip"] = skip
        config = {
            "configurable": {"thread_id": state.session.session_id},
            "run_name": f"interview-turn-{state.turn_number}",
            "metadata": sanitize_for_trace(
                {
                    "session_id": state.session.session_id,
                    "turn_number": state.turn_number,
                    "competency": state.current_competency,
                    "min_turns": self.settings.min_turns,
                    "max_turns": self.settings.max_turns,
                }
            ),
        }
        result = self._graph.invoke(payload, config=config)
        state = state_from_payload(result)
        # Record the model that actually served this turn (fallback providers
        # included), so the report's provenance line is not a guess.
        served = getattr(self.client, "last_model", "")
        if served:
            state.model_used = served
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
            max_turns=self.settings.max_turns_for(len(state.session.competencies)),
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

    def _write_question(
        self,
        *,
        state: InterviewState,
        competency: str,
        gap: str,
        simpler: bool,
        previous: list[str] | None = None,
    ) -> str:
        """Write a replacement question for the scheduler's chosen competency.

        Only called after a validation failure (wrong topic, duplicate, too
        long, or a needed simpler scaffold). Clients without this capability
        fall back to the deterministic template in ``rules``.
        """
        writer = getattr(self.client, "write_question", None)
        if not callable(writer):
            return ""
        prompt = render_question_prompt(
            job_title=state.session.job_title,
            seniority=state.session.seniority.value,
            competency=competency,
            gap=gap,
            previous_questions=previous or [],
            simpler=simpler,
        )
        try:
            return writer(
                system=prompt,
                messages=[
                    {"role": "user", "content": "Write the next question now."}
                ],
                max_tokens=300,
                temperature=0.6,
            )
        except LLMError as exc:
            logger.warning("Question regeneration failed: %s", exc)
            return ""

    @staticmethod
    def _parse_competencies(
        raw: object, seniority: str | Seniority = Seniority.mid
    ) -> list[Competency]:
        competencies: list[Competency] = []
        if isinstance(raw, list):
            for item in raw[:6]:
                try:
                    competency = Competency.model_validate(item)
                except ValidationError:
                    continue
                if all(
                    existing.name.casefold() != competency.name.casefold()
                    for existing in competencies
                ):
                    competencies.append(competency)
        # Guarantee the report has something to score against.
        index = 0
        while len(competencies) < 4:
            name = _FALLBACK_COMPETENCIES[index % len(_FALLBACK_COMPETENCIES)]
            if all(c.name.lower() != name.lower() for c in competencies):
                competencies.append(Competency(name=name, weight=2))
            index += 1
            if index > 10:  # defensive: never loop forever
                break
        return [with_resolved_anchors(c, seniority) for c in competencies]

    @staticmethod
    def _new_session_id() -> str:
        return f"INT-{uuid.uuid4().hex[:6].upper()}"
