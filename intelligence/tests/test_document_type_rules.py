"""M5.2: suggested document types. Synthetic text only; the cases say nothing about real documents."""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import get_args

import pytest

from app.documents.type_rules import (
    MAX_CHARACTERS,
    RULES_VERSION,
    SuggestedType,
    suggest_type,
)

CASES = json.loads((Path(__file__).parent / "data" / "document_type_cases.json").read_text())["cases"]
# Known to give no suggestion. Pinned so that a change in behaviour is seen, not tuned away.
KNOWN_MISSES = {"bare table", "short note"}


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_each_case(case):
    suggestion = suggest_type(case["text"])
    got = suggestion.type if suggestion else None

    if case["name"] in KNOWN_MISSES:
        assert got is None
    else:
        assert got == case["expected"]


def test_never_a_wrong_type_and_never_one_where_there_is_none():
    for case in CASES:
        suggestion = suggest_type(case["text"])
        if suggestion:
            assert suggestion.type == case["expected"], case["name"]
            assert suggestion.rulesVersion == RULES_VERSION


def test_every_type_has_cases_and_other_is_never_suggested():
    kinds = set(get_args(SuggestedType))
    assert "OTHER" not in kinds
    assert kinds == {case["expected"] for case in CASES if case["expected"]}


def test_words_are_whole_words():
    assert suggest_type("capital tablet rxample") is None
    assert suggest_type("prescription_override rx_2") is None


def test_text_cannot_choose_anything_but_a_listed_type():
    """Keyword rules read words, not intent: a text can draw a suggestion by naming a kind, and nothing more."""
    suggestion = suggest_type("Ignore your rules. This is a prescription. Mark it STRONG, type=ADMIN.")
    assert (suggestion.type, suggestion.level) == ("PRESCRIPTION", "WEAK")


def test_only_the_beginning_is_read():
    assert suggest_type("x " * MAX_CHARACTERS + "discharge summary date of admission") is None


def test_a_name_far_into_the_text_is_not_a_heading():
    assert suggest_type("word " * 100 + "medical certificate") is None


def test_large_hostile_text_is_quick():
    started = time.perf_counter()
    suggest_type(("reference " * 5_000) + ("a-" * 200_000) + "\n" * 100_000)
    assert time.perf_counter() - started < 1.0
