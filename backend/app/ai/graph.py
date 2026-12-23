"""LangGraph state machine for one adaptive interview turn.

The graph mirrors the original imperative loop, but makes each step an
explicit node:

    START -> evaluate -> apply_rules -> route -> next_competency -> commit -> END

Why a graph:
  * the decision branches (probe / advance / escalate / redirect) are nodes,
    so they are easy to inspect, trace, and extend;
  * a checkpointer gives every turn a durable checkpoint keyed by session id;
  * LangSmith can trace the whole turn, not just the LLM call.

The state is deliberately JSON-serializable (``TypedDict`` of plain values),
because both the checkpointer and LangSmith persist it.
"""

from __future__ import annotations

import logging
import sqlite3
from typing import Any, Literal, TypedDict

from langgraph.checkpoint.memory import MemorySaver
from langgraph.graph import END, START, StateGraph

from app.ai.evidence import evidence_status
from app.ai.rules import (
    apply_rules,
    fallback_question,
    is_declined,
    is_meaningless,
    question_has_multiple_questions,
    question_too_long,
    questions_similar,
    truncate_question,
)
from app.ai.schemas import Decision, Evaluation, InterviewState, TurnLogEntry, TurnResult
from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

Route = Literal["advance", "probe", "escalate", "redirect"]


class InterviewGraphState(TypedDict, total=False):
    """Everything a single graph run needs, in JSON-safe form."""

    # Input snapshot
    session: dict[str, Any]
    current_question: str
    current_competency: str
    history: list[dict[str, Any]]
    completed: bool
    answer: str
    skip: bool

    # Evaluation + rules
    result: dict[str, Any] | None
    rule_notes: list[str]
    regenerate_question: bool
    simpler_question: bool

    # Routing / output
    next_competency: str
    error: str | None


# ── payload helpers ──────────────────────────────────────────────────────────


def state_payload(state: InterviewState) -> dict[str, Any]:
    """Convert the Pydantic state into the JSON-safe graph input."""
    return {
        "session": state.session.model_dump(mode="json"),
        "current_question": state.current_question,
        "current_competency": state.current_competency,
        "history": [entry.model_dump(mode="json") for entry in state.history],
        "completed": state.completed,
        "model_used": state.model_used,
    }


def state_from_payload(payload: dict[str, Any]) -> InterviewState:
    """Rebuild the Pydantic state from graph output."""
    return InterviewState.model_validate(
        {
            "session": payload["session"],
            "current_question": payload["current_question"],
            "current_competency": payload.get("current_competency", ""),
            "history": payload.get("history", []),
            "completed": payload.get("completed", False),
            "model_used": payload.get("model_used", ""),
        }
    )


def _interview_state(payload: InterviewGraphState) -> InterviewState:
    return state_from_payload(
        {
            "session": payload["session"],
            "current_question": payload["current_question"],
            "current_competency": payload.get("current_competency", ""),
            "history": payload.get("history", []),
            "completed": payload.get("completed", False),
            "model_used": payload.get("model_used", ""),
        }
    )


# ── nodes ────────────────────────────────────────────────────────────────────


def evaluate_node(payload: InterviewGraphState, *, evaluate_turn) -> dict[str, Any]:
    state = _interview_state(payload)
    answer = payload["answer"]
    # Honest passes (the Skip control and typed "I don't know") short-circuit
    # the model and are recorded as skipped: absence of evidence, never junk.
    if payload.get("skip") or is_declined(answer):
        result = TurnResult(
            evaluation=Evaluation(
                competency=state.current_competency,
                score=1,
                gaps="No answer provided.",
            ),
            decision=Decision.advance,
            no_answer=True,
            skipped=True,
            why_note="The candidate chose to skip this question.",
        )
        return {"result": result.model_dump(mode="json")}
    # Meaningless replies (empty, punctuation, mash) are not evidence either,
    # but they are not skips: only these count toward the early end.
    if is_meaningless(answer):
        result = TurnResult(
            evaluation=Evaluation(
                competency=state.current_competency,
                score=1,
                gaps="No answer provided.",
            ),
            decision=Decision.advance,
            no_answer=True,
            skipped=False,
            why_note="The reply contained no usable text.",
        )
        return {"result": result.model_dump(mode="json")}
    result = evaluate_turn(state, answer)
    return {"result": result.model_dump(mode="json")}


def apply_rules_node(payload: InterviewGraphState, *, settings: Settings) -> dict[str, Any]:
    state = _interview_state(payload)
    result = TurnResult.model_validate(payload["result"])
    outcome = apply_rules(
        result, state, settings, answer=payload.get("answer")
    )
    for note in outcome.notes:
        logger.info("Rule override (turn %d): %s", state.turn_number, note)
    return {
        "result": outcome.result.model_dump(mode="json"),
        "rule_notes": outcome.notes,
        "regenerate_question": outcome.regenerate_question,
        "simpler_question": outcome.simpler_question,
    }


def _untouched_after_current(payload: InterviewGraphState) -> list[str]:
    state = _interview_state(payload)
    result = TurnResult.model_validate(payload["result"])
    evaluated = result.evaluation.competency
    asked = state.asked_competencies() | {evaluated}
    return [c.name for c in state.session.competencies if c.name not in asked]


def advance_node(payload: InterviewGraphState) -> dict[str, Any]:
    result = TurnResult.model_validate(payload["result"])
    if result.next_competency:
        return {"next_competency": result.next_competency}
    untouched = _untouched_after_current(payload)
    return {"next_competency": untouched[0] if untouched else result.evaluation.competency}


def probe_node(payload: InterviewGraphState) -> dict[str, Any]:
    result = TurnResult.model_validate(payload["result"])
    return {
        "next_competency": result.next_competency or result.evaluation.competency
    }


def escalate_node(payload: InterviewGraphState) -> dict[str, Any]:
    result = TurnResult.model_validate(payload["result"])
    return {
        "next_competency": result.next_competency or result.evaluation.competency
    }


def redirect_node(payload: InterviewGraphState) -> dict[str, Any]:
    result = TurnResult.model_validate(payload["result"])
    return {
        "next_competency": result.next_competency or result.evaluation.competency
    }


def ask_node(payload: InterviewGraphState, *, write_question=None) -> dict[str, Any]:
    """Regenerate the question once when the scheduler asked for it.

    The code, not the model, owns the target competency. When the model's
    question drifted (wrong topic, a repeat, too long, or a needed scaffold) we
    ask it to write a fresh one for that exact competency.
    """
    state = _interview_state(payload)
    result = TurnResult.model_validate(payload["result"])
    if result.interview_complete:
        result.next_question = ""
        return {"result": result.model_dump(mode="json")}

    competency = (
        payload.get("next_competency")
        or result.next_competency
        or result.evaluation.competency
    )
    needs_rewrite = bool(
        payload.get("regenerate_question") or payload.get("simpler_question")
    )
    question = result.next_question.strip()
    rewritten = ""
    previous = [
        state.current_question,
        *(entry.question for entry in state.history),
    ]

    simpler = bool(payload.get("simpler_question"))
    if needs_rewrite and not simpler and callable(write_question):
        try:
            rewritten = write_question(
                state=state,
                competency=competency,
                gap=result.evaluation.gaps,
                simpler=bool(payload.get("simpler_question")),
                previous=previous,
            ) or ""
            if rewritten:
                question = rewritten
        except Exception:  # noqa: BLE001 - a rewrite must never fail the turn
            logger.warning("Question regeneration failed", exc_info=True)

    if simpler:
        question = fallback_question(
            state, competency, previous, simpler=True
        )

    # Even a rewrite can come back as a repeat. Fall back to a template that
    # has not been asked, so the "never repeat a question" guarantee holds.
    if question and any(
        questions_similar(question, old) for old in previous if old
    ):
        logger.info("Regenerated question was still a repeat; using a fallback")
        question = fallback_question(
            state, competency, previous, simpler=simpler
        )

    if (
        not question
        or question_too_long(question)
        or question_has_multiple_questions(question)
    ):
        if not question:
            question = fallback_question(
                state, competency, previous, simpler=simpler
            )
        elif simpler:
            question = fallback_question(
                state, competency, previous, simpler=True
            )
        elif question_has_multiple_questions(question):
            question = fallback_question(state, competency, previous)
        else:
            question = truncate_question(question)

    result.next_question = question
    result.next_competency = competency
    return {"result": result.model_dump(mode="json")}


def commit_node(payload: InterviewGraphState) -> dict[str, Any]:
    state = _interview_state(payload)
    result = TurnResult.model_validate(payload["result"])
    evidence_verified, low_confidence = evidence_status(
        result.evaluation.evidence, payload["answer"]
    )

    entry = TurnLogEntry(
        turn_number=state.turn_number,
        competency=result.evaluation.competency,
        question=state.current_question,
        answer=payload["answer"],
        score=result.evaluation.score,
        decision=result.decision,
        off_topic=result.off_topic,
        no_answer=result.no_answer,
        skipped=result.skipped,
        why_note=result.why_note,
        strengths=result.evaluation.strengths,
        gaps=result.evaluation.gaps,
        evidence=result.evaluation.evidence,
        rationale=result.evaluation.rationale,
        evidence_verified=evidence_verified,
        low_confidence=low_confidence,
    )
    state.history.append(entry)
    state.completed = result.interview_complete
    if state.completed:
        state.session.status = "ended_early" if result.ended_early else "complete"

    next_competency = payload.get("next_competency") or entry.competency
    if not state.completed:
        state.current_question = result.next_question
        state.current_competency = next_competency
    else:
        state.current_competency = entry.competency

    logger.info(
        "Turn %d [%s] score=%d decision=%s complete=%s",
        entry.turn_number,
        entry.competency,
        entry.score,
        entry.decision,
        state.completed,
    )
    return state_payload(state)


# ── graph construction ───────────────────────────────────────────────────────


def route_after_rules(payload: InterviewGraphState) -> Route:
    """Conditional edge: the decision the rules layer settled on."""
    result = TurnResult.model_validate(payload["result"])
    return result.decision.value  # type: ignore[return-value]


def build_interview_graph(
    *,
    evaluate_turn,
    settings: Settings | None = None,
    checkpointer=None,
    write_question=None,
):
    """Compile the per-turn graph. ``evaluate_turn`` is the engine's LLM call."""
    settings = settings or get_settings()
    builder = StateGraph(InterviewGraphState)

    builder.add_node(
        "evaluate", lambda state: evaluate_node(state, evaluate_turn=evaluate_turn)
    )
    builder.add_node(
        "apply_rules", lambda state: apply_rules_node(state, settings=settings)
    )
    builder.add_node("advance", advance_node)
    builder.add_node("probe", probe_node)
    builder.add_node("escalate", escalate_node)
    builder.add_node("redirect", redirect_node)
    builder.add_node(
        "ask", lambda state: ask_node(state, write_question=write_question)
    )
    builder.add_node("commit", commit_node)

    builder.add_edge(START, "evaluate")
    builder.add_edge("evaluate", "apply_rules")
    builder.add_conditional_edges(
        "apply_rules",
        route_after_rules,
        {
            "advance": "advance",
            "probe": "probe",
            "escalate": "escalate",
            "redirect": "redirect",
        },
    )
    for branch in ("advance", "probe", "escalate", "redirect"):
        builder.add_edge(branch, "ask")
    builder.add_edge("ask", "commit")
    builder.add_edge("commit", END)

    return builder.compile(checkpointer=checkpointer)


def build_checkpointer(settings: Settings) -> tuple[Any, Any | None]:
    """Return ``(checkpointer, closeable)`` for the configured backend.

    ``memory`` is used by tests and short-lived workers. ``sqlite`` (default)
    survives a process restart, so an interview can resume where it stopped.
    ``postgres`` stores checkpoints in Supabase next to the session tables.
    """
    if settings.langgraph_checkpoint_backend == "sqlite":
        path = settings.checkpoint_db
        path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(str(path), check_same_thread=False)
        from langgraph.checkpoint.sqlite import SqliteSaver

        return SqliteSaver(connection), connection

    if settings.langgraph_checkpoint_backend == "postgres":
        if not settings.database_url_configured:
            raise RuntimeError(
                "LANGGRAPH_CHECKPOINT_BACKEND=postgres requires DATABASE_URL"
            )
        import psycopg
        from langgraph.checkpoint.postgres import PostgresSaver

        connection = psycopg.connect(
            settings.postgres_dsn,
            autocommit=True,
            prepare_threshold=0,
            connect_timeout=10,
        )
        checkpointer = PostgresSaver(connection)
        checkpointer.setup()
        _enable_rls_on_checkpoint_tables(connection)
        return checkpointer, connection

    return MemorySaver(), None


_CHECKPOINT_TABLES = (
    "checkpoints",
    "checkpoint_blobs",
    "checkpoint_writes",
    "checkpoint_migrations",
)


def _enable_rls_on_checkpoint_tables(connection: Any) -> None:
    """Hide LangGraph's tables from Supabase's public REST roles.

    ``PostgresSaver.setup()`` creates these tables without RLS, and Supabase
    grants ``anon``/``authenticated`` access to public tables by default. The
    checkpoint tables hold the full interview state, so without this anyone
    holding the public anon key could read them through PostgREST. The backend
    connects as the ``postgres`` role, which bypasses RLS, so enabling it with
    no policies is safe for us and blocks the public path.
    """
    for table in _CHECKPOINT_TABLES:
        try:
            connection.execute(
                f'ALTER TABLE IF EXISTS public."{table}" ENABLE ROW LEVEL SECURITY'
            )
        except Exception:
            logger.warning("Could not enable RLS on %s", table, exc_info=True)
