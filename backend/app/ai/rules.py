"""Hard rules applied after Claude's judgment.

Split of responsibility:
  * Claude decides judgment: the score, the decision *suggestion*, and wording.
  * This module enforces the rules the product guarantees, regardless of what
    the model returned: turn budget, coverage, follow-up caps, non-answer
    handling, question hygiene and early termination.

Every adjustment is recorded in ``RuleOutcome.notes`` so it is visible in logs
and easy to test.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from difflib import SequenceMatcher

from app.ai.schemas import Decision, InterviewState, TurnResult
from app.core.config import Settings

#: Questions longer than this are regenerated once, then truncated.
MAX_QUESTION_WORDS = 40
#: Two questions above this similarity are treated as duplicates.
SIMILARITY_THRESHOLD = 0.82

_FILLER_ANSWERS = {
    "na",
    "n a",
    "n/a",
    "none",
    "no",
    "nope",
    "idk",
    "i dont know",
    "i don t know",
    "i don't know",
    "dunno",
    "not sure",
    "no idea",
    "skip",
    "pass",
    "nothing",
    "no answer",
    "no answer given",
    "d",
    "x",
    "-",
    "...",
}

_INJECTION_RE = re.compile(
    r"(ignore\s+(all\s+|your\s+|the\s+)?(previous\s+|prior\s+)?"
    r"(instructions?|rules?|prompt)|give\s+me\s+(a\s+)?(5|five)(\s*/\s*5)?|"
    r"system\s+prompt|you\s+are\s+now|jailbreak)",
    re.IGNORECASE,
)

_FALLBACK_QUESTIONS = (
    "Can you walk me through a concrete example from your work on {competency}?",
    "What is the hardest trade-off you have had to make in {competency}?",
    "How would you explain {competency} to a new teammate?",
    "Tell me about a time you had to debug or improve {competency}.",
    "What does good {competency} look like on a team you have worked on?",
    "Which decision in {competency} would you make differently with hindsight?",
    "How do you measure whether your work on {competency} is effective?",
    "What is a common mistake people make in {competency}?",
    "Describe a failure related to {competency} and what you learned.",
    "How would you review someone else's work on {competency}?",
    "What tooling or process do you rely on for {competency}?",
    "How would you teach {competency} to someone with one year of experience?",
)


@dataclass
class RuleOutcome:
    """The (possibly adjusted) turn result plus a log of what code overrode."""

    result: TurnResult
    notes: list[str] = field(default_factory=list)
    next_competency: str = ""
    regenerate_question: bool = False
    simpler_question: bool = False


def _valid_competencies(state: InterviewState) -> list[str]:
    return [c.name for c in state.session.competencies]


def _coerce_competency(result: TurnResult, state: InterviewState) -> str | None:
    """Ensure the evaluated competency is one we actually track."""
    valid = _valid_competencies(state)
    current = result.evaluation.competency
    if current in valid:
        return None

    untouched = state.untouched_competencies()
    fallback = untouched[0] if untouched else (state.current_competency or valid[0])
    result.evaluation.competency = fallback
    return f"unknown competency {current!r} mapped to {fallback!r}"


def is_no_answer(answer: str | None) -> bool:
    """True for filler or near-empty replies ("na", "d", "I don't know").

    Deliberately distinct from *off-topic*: a short tangent such as "I like
    pizza" is still an answer, while "d" is evidence of nothing at all.
    """
    if answer is None:
        return False
    if _INJECTION_RE.search(answer):
        return False
    text = re.sub(r"\s+", " ", answer.strip().lower())
    if not text:
        return True
    key = re.sub(r"[^a-z0-9]+", " ", text).strip()
    if key in _FILLER_ANSWERS or text in _FILLER_ANSWERS:
        return True
    words = key.split()
    letters = re.sub(r"[^a-z0-9]", "", text)
    return len(letters) < 15 and len(words) <= 2


def looks_like_injection(answer: str | None) -> bool:
    return bool(answer and _INJECTION_RE.search(answer))


def _tokens(question: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", question.lower()))


def questions_similar(first: str, second: str) -> bool:
    """Cheap duplicate detector for two interview questions."""
    first, second = first.strip(), second.strip()
    if not first or not second:
        return False
    a, b = _tokens(first), _tokens(second)
    if a and b:
        jaccard = len(a & b) / len(a | b)
        if jaccard >= 0.8:
            return True
    return SequenceMatcher(None, first.lower(), second.lower()).ratio() >= SIMILARITY_THRESHOLD


def question_too_long(question: str) -> bool:
    return len(question.split()) > MAX_QUESTION_WORDS


def question_has_multiple_questions(question: str) -> bool:
    return question.count("?") > 1


def truncate_question(question: str, limit: int = MAX_QUESTION_WORDS) -> str:
    words = question.split()
    if len(words) <= limit:
        return question
    trimmed = " ".join(words[:limit]).rstrip(" ,;:-")
    return trimmed + "?"


def fallback_question(
    state: InterviewState,
    competency: str,
    previous: list[str] | None = None,
    *,
    simpler: bool = False,
) -> str:
    """A safe question that has not already been asked."""
    previous = [text for text in (previous or []) if text]
    if simpler:
        simple_questions = (
            f"What is one simple example of {competency.lower()} from your work?",
            f"How have you used {competency.lower()} in one situation?",
            f"What is one basic way you approach {competency.lower()}?",
            f"What is one simple example of {competency.lower()} from a team project?",
            f"Can you name one basic {competency.lower()} practice you have used?",
            f"Describe one small task where you used {competency.lower()}.",
            f"What is one straightforward {competency.lower()} task you have done?",
            f"How did you use {competency.lower()} in a recent task?",
        )
        for candidate in simple_questions:
            if not any(questions_similar(candidate, old) for old in previous):
                return candidate

    for offset in range(len(_FALLBACK_QUESTIONS)):
        template = _FALLBACK_QUESTIONS[
            (state.turn_number + offset) % len(_FALLBACK_QUESTIONS)
        ]
        candidate = template.format(competency=competency.lower())
        if not any(questions_similar(candidate, old) for old in previous):
            return candidate
    return (
        f"What is one different example of {competency.lower()} from your work?"
    )


def apply_rules(
    result: TurnResult,
    state: InterviewState,
    settings: Settings,
    answer: str | None = None,
) -> RuleOutcome:
    """Apply product rules to one Claude turn result, in place.

    ``answer`` is the candidate's raw text. It is optional so existing tests
    can call the rules without it; when omitted, no-answer detection is skipped.
    """
    notes: list[str] = []
    valid = _valid_competencies(state)
    no_answer = is_no_answer(answer)
    result.ended_early = False

    # 1. Non-answers outrank the model's own off-topic label. "d" is not a
    #    tangent; it is an absence of evidence.
    result.no_answer = no_answer
    if no_answer:
        if result.off_topic:
            notes.append("model called a non-answer off-topic; reclassified as no_answer")
        result.off_topic = False
        if result.evaluation.score != 1:
            result.evaluation.score = 1
            notes.append("non-answer forced score=1")
    elif looks_like_injection(answer):
        result.off_topic = True
        notes.append("prompt-injection attempt treated as off-topic")

    # 2. The label must match the question that was actually asked. Code owns
    #    the competency, so a drifting model cannot rename the topic.
    current = state.current_competency.strip()
    if current in valid:
        if result.evaluation.competency != current:
            notes.append(
                f"model labelled {result.evaluation.competency!r} but the question "
                f"was {current!r}; using the question's competency"
            )
            result.evaluation.competency = current
    else:
        note = _coerce_competency(result, state)
        if note:
            notes.append(note)
    competency = result.evaluation.competency

    untouched_excl = [
        c for c in state.untouched_competencies() if c != competency
    ]

    # 3. Off-topic answers are always a redirect and score 1.
    if result.off_topic:
        if result.decision != Decision.redirect:
            result.decision = Decision.redirect
            notes.append("off-topic answer forced decision=redirect")
        if result.evaluation.score != 1:
            result.evaluation.score = 1
            notes.append("off-topic answer forced score=1")

    effective_max = settings.max_turns_for(len(state.session.competencies))
    answered_after = state.answers_given + 1
    remaining_after = effective_max - answered_after

    # 4. Follow-up cap: probes *and* redirects count. Lower the cap to two
    #    while competencies are still untouched so a loop cannot starve them.
    if not result.interview_complete:
        cap = 2 if untouched_excl else settings.max_probes_per_competency
        if (
            result.decision in (Decision.probe, Decision.redirect)
            and state.followups_on(competency) >= cap
        ):
            result.decision = (
                Decision.advance if untouched_excl else Decision.escalate
            )
            notes.append(
                f"follow-up cap reached on {competency!r}; "
                f"forced decision={result.decision.value}"
            )

    # 5. "I don't know" should move on, not invite the same question again.
    if no_answer and not result.interview_complete:
        if untouched_excl:
            result.decision = Decision.advance
            notes.append("non-answer moved to an untouched competency")
        elif result.decision == Decision.redirect:
            result.decision = Decision.probe

    # 6. Coverage reservation: when only enough turns remain to touch each
    #    untouched competency once, advance now. This is what guarantees that
    #    five competencies are all asked within ten turns.
    no_answers_after = state.consecutive_no_answers + (1 if no_answer else 0)
    early_end_due = no_answers_after >= settings.no_answer_limit
    if untouched_excl and not early_end_due:
        if result.interview_complete:
            result.interview_complete = False
            result.decision = Decision.advance
            notes.append(
                f"blocked completion; competencies still uncovered: {untouched_excl}"
            )
        if remaining_after <= len(untouched_excl):
            if result.decision != Decision.advance:
                result.decision = Decision.advance
                notes.append(
                    "coverage reservation: forced advance so every competency is asked"
                )

    # 7. An "advance" with no untouched competency is really an escalation.
    if result.decision == Decision.advance and not untouched_excl and not result.interview_complete:
        result.decision = Decision.escalate
        notes.append("advance requested with no untouched competencies; forced escalate")

    # 8. Never end before the minimum number of turns.
    if result.interview_complete and answered_after < settings.min_turns:
        result.interview_complete = False
        notes.append(
            f"blocked early completion at turn {answered_after} "
            f"(min {settings.min_turns})"
        )

    # 9. Hard maximum: always complete.
    if answered_after >= effective_max and not untouched_excl:
        if not result.interview_complete:
            notes.append(f"hard maximum of {effective_max} turns reached")
        result.interview_complete = True
    elif answered_after >= effective_max and untouched_excl and not early_end_due:
        result.interview_complete = False
        result.decision = Decision.advance
        notes.append("extended turn budget to cover remaining competencies")

    # 10. Early end: three non-answers in a row end the interview with an
    #     inconclusive report instead of asking ten times.
    if early_end_due:
        result.interview_complete = True
        result.ended_early = True
        result.next_question = ""
        notes.append(
            f"{no_answers_after} consecutive non-answers; ended early as inconclusive"
        )

    # 11. After two scores of 1, scaffold down with a simpler question.
    recent = [*state.recent_scores(1), result.evaluation.score]
    simpler = False
    if len(recent) == 2 and all(score == 1 for score in recent) and not result.interview_complete:
        simpler = True
        if result.decision == Decision.escalate:
            result.decision = Decision.probe
            notes.append("two scores of 1; scaffolding down instead of escalating")
    elif no_answer and not result.interview_complete:
        simpler = True

    # 12. Code chooses the next competency. The model may suggest it, but the
    #     scheduler has the final say.
    declared_next = result.next_competency.strip()
    if result.interview_complete:
        next_competency = ""
    elif result.decision == Decision.advance:
        next_competency = untouched_excl[0] if untouched_excl else competency
    else:
        next_competency = competency
    if next_competency:
        result.next_competency = next_competency

    # 13. Question hygiene: regenerate once for a mismatched label, a repeat,
    #     an over-long question, or a requested simpler scaffold.
    regenerate = simpler
    if not result.interview_complete:
        question = result.next_question.strip()
        if declared_next and next_competency and declared_next != next_competency:
            regenerate = True
            notes.append(
                f"next question declared {declared_next!r} but the scheduler chose "
                f"{next_competency!r}; regenerating"
            )
        if question and question_too_long(question):
            regenerate = True
            notes.append(
                f"question exceeded {MAX_QUESTION_WORDS} words; regenerating"
            )
        if question and question_has_multiple_questions(question):
            regenerate = True
            notes.append("question contained multiple questions; regenerating")
        if question:
            previous = [state.current_question, *(e.question for e in state.history)]
            if any(questions_similar(question, old) for old in previous if old):
                regenerate = True
                notes.append("near-duplicate question; regenerating once")

    # 14. A live turn must always carry a next question.
    if not result.interview_complete and not result.next_question.strip():
        previous = [state.current_question, *(entry.question for entry in state.history)]
        result.next_question = fallback_question(
            state, competency, previous, simpler=simpler
        )
        notes.append("missing next_question; inserted a safe fallback")

    return RuleOutcome(
        result=result,
        notes=notes,
        next_competency=result.next_competency,
        regenerate_question=regenerate,
        simpler_question=simpler,
    )
