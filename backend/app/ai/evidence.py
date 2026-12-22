"""Deterministic checks for score evidence quotes.

The model is asked for a verbatim excerpt from the candidate's answer. This
module validates that claim against the stored transcript so a paraphrase or
invented quote is never presented as a verbatim quote match. A match confirms
text presence only; it does not prove the score is justified.
"""

from __future__ import annotations

import re

from app.ai.schemas import TurnLogEntry

_ELLIPSIS_RE = re.compile(r"(?:\.\.\.|…)+")
_TOKEN_RE = re.compile(r"[a-z0-9]+")


def _tokens(text: str) -> list[str]:
    return _TOKEN_RE.findall(text.casefold())


def _find_tokens(haystack: list[str], needle: list[str], start: int = 0) -> int | None:
    """Return the first contiguous match at or after ``start``, or ``None``."""
    if not needle or len(needle) > len(haystack):
        return None
    first = needle[0]
    width = len(needle)
    for index in range(start, len(haystack) - width + 1):
        if haystack[index] == first and haystack[index : index + width] == needle:
            return index
    return None


def evidence_matches_answer(evidence: str, answer: str) -> bool:
    """True when ``evidence`` is a contiguous quote (or ordered ellipsis chunks).

    Matching ignores case, punctuation and whitespace. Excerpts joined by an
    ellipsis must appear in the same order as the answer.
    """
    quote = (evidence or "").strip()
    source = (answer or "").strip()
    if not quote or not source:
        return False
    answer_tokens = _tokens(source)
    chunks = [chunk for chunk in _ELLIPSIS_RE.split(quote) if chunk.strip()]
    if not chunks:
        return False
    cursor = 0
    for chunk in chunks:
        tokens = _tokens(chunk)
        found = _find_tokens(answer_tokens, tokens, cursor)
        if found is None:
            return False
        cursor = found + len(tokens)
    return True


def evidence_status(evidence: str, answer: str) -> tuple[bool, bool]:
    """Return ``(evidence_verified, low_confidence)`` for a scored turn."""
    verified = evidence_matches_answer(evidence, answer)
    return verified, not verified


def turn_has_verified_evidence(entry: TurnLogEntry) -> bool:
    """Whether a stored turn's evidence quote really appears in the answer."""
    if not entry.evidence.strip():
        return False
    return evidence_matches_answer(entry.evidence, entry.answer)
