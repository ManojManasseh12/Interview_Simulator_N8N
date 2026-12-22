"""Tests for deterministic verification of score evidence quotes."""

from __future__ import annotations

from app.ai.evidence import (
    evidence_matches_answer,
    evidence_status,
    turn_has_verified_evidence,
)
from tests.conftest import make_entry


def test_verbatim_quote_matches_despite_case_punctuation_and_spacing():
    answer = "I would use a Token-Bucket in Redis with per-tenant limits."
    assert evidence_matches_answer("token bucket in redis", answer)
    assert evidence_matches_answer("  Token-Bucket ... per tenant   limits ", answer)


def test_every_ellipsis_chunk_must_appear_in_order():
    answer = "We use a token bucket in Redis, with per-tenant limits and retries."
    assert evidence_matches_answer("token bucket ... per tenant limits", answer)
    assert not evidence_matches_answer(
        "token bucket ... sliding window", answer
    )
    assert not evidence_matches_answer(
        "per tenant limits ... token bucket", answer
    )


def test_paraphrased_invented_or_empty_evidence_does_not_match():
    answer = "We use a token bucket in Redis, with per-tenant limits."
    assert not evidence_matches_answer("We deploy a rate limiter", answer)
    assert not evidence_matches_answer("Redis token bucket", answer)
    assert not evidence_matches_answer("", answer)
    assert not evidence_matches_answer("token bucket", "")
    assert not evidence_matches_answer("...", answer)


def test_evidence_status_flags_missing_or_unverified_quotes():
    assert evidence_status("token bucket", "Use a token bucket.") == (True, False)
    assert evidence_status("sliding window", "Use a token bucket.") == (False, True)
    assert evidence_status("", "Use a token bucket.") == (False, True)


def test_turn_verification_recomputes_against_the_stored_answer():
    entry = make_entry(
        1,
        "API design",
        4,
        "advance",
        answer="We use a token bucket in Redis.",
        evidence="token bucket",
    )
    assert turn_has_verified_evidence(entry) is True

    # A stale or buggy flag cannot make an invented quote count as verified.
    entry.evidence_verified = True
    entry.evidence = "invented quote"
    assert turn_has_verified_evidence(entry) is False

    entry.evidence = ""
    assert turn_has_verified_evidence(entry) is False
