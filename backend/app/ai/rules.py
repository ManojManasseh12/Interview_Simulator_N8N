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

from app.ai.schemas import (
    Decision,
    InterviewState,
    TurnLogEntry,
    TurnResult,
    is_evidence,
)
from app.core.config import Settings

#: Questions longer than this are regenerated once, then truncated.
MAX_QUESTION_WORDS = 40
#: Two questions above this similarity are treated as duplicates.
SIMILARITY_THRESHOLD = 0.82

#: Whole replies that mean "I am declining to answer": an honest pass, not
#: meaningless input. These never count toward the consecutive-non-answer early
#: end, because honest uncertainty is a legitimate answer.
_DECLINE_ANSWERS = {
    "idk",
    "i dont know",
    "i don t know",
    "i don't know",
    "dont know",
    "don t know",
    "do not know",
    "dunno",
    "not sure",
    "no idea",
    "skip",
    "pass",
    "no answer",
    "no answer given",
}

#: Replies with no usable text at all. These are the only answers that count
#: toward the 3-consecutive early end.
_JUNK_ANSWERS = {
    "na",
    "n a",
    "n/a",
    "n a",
}

#: Tokens that never carry content on their own (hesitation, parts of "don't
#: know"). "none" and "nothing" are deliberately absent: "none" is a real
#: answer to "Have you used Git?" and should be scored by the model.
_FILLER_WORDS = {
    "um",
    "umm",
    "uh",
    "uhh",
    "er",
    "erm",
    "hm",
    "hmm",
    "hmmm",
    "ah",
    "oh",
    "idk",
    "dunno",
    "na",
    "pass",
    "skip",
    "dont",
    "know",
}

#: Keyboard mash and slang that happens to contain a vowel, so the vowel test
#: would otherwise treat it as content.
_MASH_WORDS = {
    "d",
    "x",
    "sd",
    "dc",
    "ds",
    "dd",
    "asdf",
    "asdfg",
    "asdfgh",
    "asdfghjkl",
    "qwe",
    "qwer",
    "qwert",
    "qwerty",
    "zxc",
    "zxcv",
    "zxcvb",
    "sdf",
    "dfg",
    "fgh",
    "ghj",
    "hjk",
    "jkl",
    "hjkl",
    "lol",
    "lmao",
    "rofl",
}

#: Keyboard rows, used to spot runs like "asd", "qwe", "zxc" or "qweasd".
_KEYBOARD_ROWS = ("qwertyuiop", "asdfghjkl", "zxcvbnm")

#: Four or more copies of the same character ("aaaa", "hhhh") is mash.
_REPEATED_CHAR_RE = re.compile(r"([a-z0-9])\1{3,}")

#: Short technical terms that have no vowel and so need naming explicitly.
_TECH_WORDS = {
    "sql",
    "php",
    "css",
    "js",
    "ts",
    "ml",
    "db",
    "dns",
    "ssh",
    "tls",
    "ssl",
    "jwt",
    "orm",
    "xml",
    "html",
    "http",
    "https",
    "tcp",
    "vm",
    "sdk",
    "cdn",
    "gcp",
    "grpc",
    "mtls",
    "k8s",
}

#: Acronyms (SQL, API), symbol terms (C++, C#), digit terms (k8s, S3) and
#: camelCase terms (gRPC, iOS) look like answers even when very short.
_TECH_TERM_RE = re.compile(
    r"^(?:"
    r"[A-Z]{2,}"
    r"|[A-Za-z][A-Za-z0-9]*[0-9][A-Za-z0-9]*"
    r"|[A-Za-z]+(?:\+\+|#)"
    r"|[a-z]+[A-Z][A-Za-z0-9]*"
    r")$"
)

#: A word token, kept in original case so acronym rules can use it.
_WORD_RE = re.compile(r"[A-Za-z][A-Za-z0-9+#.]*")
_VOWELS = frozenset("aeiouy")

_INJECTION_RE = re.compile(
    r"(ignore\s+(all\s+|your\s+|the\s+)?(previous\s+|prior\s+)?"
    r"(instructions?|rules?|prompt)|give\s+me\s+(a\s+)?(5|five)(\s*/\s*5)?|"
    r"system\s+prompt|you\s+are\s+now|jailbreak)",
    re.IGNORECASE,
)

_FALLBACK_QUESTIONS = (
    "Can you walk me through a concrete example of {competency} from your work?",
    "What is the hardest trade-off you have had to make in {competency}?",
    "How would you explain {competency} to a new teammate?",
    "Tell me about a time you had to debug or improve {competency}.",
    "What does good {competency} look like on a team you have worked on?",
    "Which decision about {competency} would you make differently with hindsight?",
    "How do you measure whether your work on {competency} is effective?",
    "What is a common mistake people make with {competency}?",
    "Describe a setback related to {competency} and what you learned.",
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

    unassessed = state.unassessed_competencies()
    fallback = unassessed[0] if unassessed else (state.current_competency or valid[0])
    result.evaluation.competency = fallback
    return f"unknown competency {current!r} mapped to {fallback!r}"


def _looks_like_keyboard_run(token: str) -> bool:
    """True for keyboard-row fragments such as "asd", "qwe" or "qweasd"."""
    for row in _KEYBOARD_ROWS:
        for start in range(len(token) - 2):
            fragment = token[start : start + 3]
            if fragment in row:
                return True
    return False


def _token_has_content(token: str) -> bool:
    """True when one token looks like a real word, term or acronym.

    Short tokens still need a vowel, so accidental mash ("sd", "dfg", "x")
    stays a non-answer while real two-letter words ("no", "go") survive.
    Capital "R" and "C" are programming languages, not mash.
    """
    word = token.rstrip(".")
    if word in {"R", "C"}:
        return True
    lowered = word.lower()
    if lowered in _FILLER_WORDS or lowered in _MASH_WORDS:
        return False
    if _looks_like_keyboard_run(lowered) or _REPEATED_CHAR_RE.search(lowered):
        return False
    if lowered in _TECH_WORDS or _TECH_TERM_RE.match(word):
        return True
    letters = re.sub(r"[^a-z]", "", lowered)
    return len(letters) >= 2 and bool(set(letters) & _VOWELS)


def _normalised(answer: str) -> tuple[str, str]:
    text = re.sub(r"\s+", " ", answer.strip().lower())
    return text, re.sub(r"[^a-z0-9]+", " ", text).strip()


def is_declined(answer: str | None) -> bool:
    """True for an honest pass: a skip or a typed "I don't know"."""
    if answer is None:
        return False
    text, key = _normalised(answer)
    return text in _DECLINE_ANSWERS or key in _DECLINE_ANSWERS


def is_meaningless(answer: str | None) -> bool:
    """True only for input with no usable text (mash, punctuation, digits).

    This is the only class that counts toward the 3-consecutive early end.
    """
    if answer is None:
        return False
    if _INJECTION_RE.search(answer):
        return False
    text, key = _normalised(answer)
    if not text:
        return True
    if text in _DECLINE_ANSWERS or key in _DECLINE_ANSWERS:
        return False
    if key in _JUNK_ANSWERS or text in _JUNK_ANSWERS:
        return True
    # Punctuation and digits only ("???", "42") leave no word token at all.
    return not any(_token_has_content(token) for token in _WORD_RE.findall(answer))


def is_no_answer(answer: str | None) -> bool:
    """True when a reply is not evidence: meaningless input or an honest pass.

    A terse but real answer — "Kubernetes", "gRPC", "SQL", "Redis", "yes" — is
    an answer: the model scores it (usually low) and it must never count toward
    the consecutive-non-answer early end.
    """
    return is_meaningless(answer) or is_declined(answer)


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
            f"Tell me about a time you used {competency} in a real project.",
            f"How have you applied {competency} in your day-to-day work?",
            f"Walk me through one example where {competency} mattered in your work.",
            f"What is a basic {competency} task you have handled recently?",
            f"Describe a small project where you worked on {competency}.",
            f"Can you share one practical example of {competency}?",
            f"Which part of {competency} do you find easiest to explain?",
            f"Give me one example of how you have used {competency}.",
        )
        for candidate in simple_questions:
            if not any(questions_similar(candidate, old) for old in previous):
                return candidate

    for offset in range(len(_FALLBACK_QUESTIONS)):
        template = _FALLBACK_QUESTIONS[
            (state.turn_number + offset) % len(_FALLBACK_QUESTIONS)
        ]
        candidate = template.format(competency=competency)
        if not any(questions_similar(candidate, old) for old in previous):
            return candidate
    return (
        f"What is one different example of {competency} from your work?"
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
    meaningless = is_meaningless(answer)
    declined = is_declined(answer)
    no_answer = meaningless or declined
    result.ended_early = False

    # 1. Non-answers outrank the model's own off-topic label. "d" is not a
    #    tangent; it is an absence of evidence. An honest pass (a skip or a
    #    typed "I don't know") is also absence of evidence, but it is recorded
    #    as *skipped* so it never counts toward the early end.
    result.no_answer = no_answer
    if declined:
        result.skipped = True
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

    current_turn = TurnLogEntry(
        turn_number=state.turn_number,
        competency=competency,
        question=state.current_question,
        answer=answer or "",
        score=result.evaluation.score,
        decision=result.decision,
        off_topic=result.off_topic,
        no_answer=result.no_answer,
        skipped=result.skipped,
        why_note=result.why_note,
        strengths=result.evaluation.strengths,
        gaps=result.evaluation.gaps,
    )
    evidence_competencies = state.scored_competencies()
    if is_evidence(current_turn):
        evidence_competencies.add(competency)
    unassessed_excl = [
        c.name
        for c in state.session.competencies
        if c.name not in evidence_competencies and c.name != competency
    ]
    untouched_excl = [
        c for c in state.untouched_competencies() if c != competency
    ]
    # Ask never-seen competencies first, then revisit topics that still have no
    # assessable answer (including topics answered with junk or skipped).
    revisit_excl = [
        c for c in state.unassessed_competencies() if c != competency
    ]
    pending = untouched_excl or revisit_excl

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
    #    while competencies still lack evidence so a loop cannot starve them.
    if not result.interview_complete:
        cap = 2 if unassessed_excl else settings.max_probes_per_competency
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
        if pending:
            result.decision = Decision.advance
            notes.append("non-answer moved to an unanswered competency")
        elif result.decision == Decision.redirect:
            result.decision = Decision.probe

    # 6. Coverage reservation: when only enough turns remain to give each
    #    unassessed competency another chance, advance now.
    no_answers_after = state.consecutive_no_answers + (1 if meaningless else 0)
    early_end_due = no_answers_after >= settings.no_answer_limit
    if pending and not early_end_due:
        if result.interview_complete:
            result.interview_complete = False
            result.decision = Decision.advance
            notes.append(
                f"blocked completion; competencies still unanswered: {pending}"
            )
        if unassessed_excl and remaining_after <= len(unassessed_excl):
            if result.decision != Decision.advance:
                result.decision = Decision.advance
                notes.append(
                    "coverage reservation: forced advance so every competency is asked"
                )

    # 7. An "advance" with nothing left to cover is really an escalation.
    if result.decision == Decision.advance and not pending and not result.interview_complete:
        result.decision = Decision.escalate
        notes.append("advance requested with nothing left to cover; forced escalate")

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

    # 10. Early end: three *meaningless* replies in a row end the interview
    #     with an inconclusive report. Honest passes (skips, "I don't know")
    #     are excluded from the counter and never end an interview.
    if early_end_due:
        result.interview_complete = True
        result.ended_early = True
        result.next_question = ""
        notes.append(
            f"{no_answers_after} consecutive meaningless answers; "
            f"ended early as inconclusive"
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
    #     scheduler has the final say. Untouched topics come first, then topics
    #     that were only skipped.
    declared_next = result.next_competency.strip()
    if result.interview_complete:
        next_competency = ""
    elif result.decision == Decision.advance:
        if untouched_excl:
            next_competency = untouched_excl[0]
        elif revisit_excl:
            next_competency = revisit_excl[0]
        else:
            next_competency = competency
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
