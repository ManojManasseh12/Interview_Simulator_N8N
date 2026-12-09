"""Tests for strict JSON extraction from model output."""

from __future__ import annotations

import pytest

from app.ai.llm import LLMError, extract_json


def test_plain_json():
    assert extract_json('{"a": 1}') == {"a": 1}


def test_fenced_json():
    raw = '```json\n{"a": 1, "b": [1, 2]}\n```'
    assert extract_json(raw) == {"a": 1, "b": [1, 2]}


def test_prose_around_json():
    raw = 'Sure, here is the result:\n{"decision": "probe"}\nHope that helps!'
    assert extract_json(raw) == {"decision": "probe"}


def test_nested_braces_and_strings():
    raw = 'prefix {"a": {"b": "has } brace"}, "c": 2} suffix'
    assert extract_json(raw) == {"a": {"b": "has } brace"}, "c": 2}


def test_escaped_quote_inside_string():
    raw = '{"text": "he said \\"hi\\"", "n": 1}'
    assert extract_json(raw) == {"text": 'he said "hi"', "n": 1}


def test_no_json_raises():
    with pytest.raises(LLMError):
        extract_json("no json here at all")


def test_invalid_json_raises():
    with pytest.raises(LLMError):
        extract_json("{not valid json}")
