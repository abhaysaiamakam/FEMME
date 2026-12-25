"""Strength gates for the fertility mechanism (M7.2 D14, D15), on seeded simulated women with known ovulation.

The simulation's physiology is our own test input and says nothing clinical. The rule parameters given to the engine
here are synthetic and match the simulation; the last tests show what happens when they do not, which is the reason
every number is a reviewed rule. Thresholds were set after the first measurement on 2026-12-06 and are frozen.
"""

from __future__ import annotations

import pytest

from app.reproductive.evaluation.fertility_harness import evaluate_fertility_archetype
from app.reproductive.evaluation.fertility_simulator import (
    ARCHETYPES,
    MATCHED_PARAMETERS,
    simulate_fertile_woman,
)

WOMEN = 60
SEED = 20261206
BY_NAME = {archetype.name: archetype for archetype in ARCHETYPES}


@pytest.fixture(scope="module")
def results():
    return {name: evaluate_fertility_archetype(archetype, WOMEN, SEED).summary() for name, archetype in BY_NAME.items()}


def test_calendar_only_estimates_for_regular_cycles_are_useful_and_honestly_wide(results):
    result = results["calendar_only_regular"]
    assert result["abstention_rate"] <= 0.05
    assert result["mae_days"] <= 2.0
    assert result["window_contains_truth"] >= 0.70
    assert result["band_contains_truth"] >= 0.90        # the band is the honest statement of the uncertainty
    assert result["calendar_only_share"] == 1.0


def test_irregular_cycles_without_evidence_are_withheld_not_guessed(results):
    result = results["calendar_only_irregular"]
    assert result["abstention_rate"] >= 0.80


def test_a_temperature_chart_finds_ovulation_and_beats_the_calendar(results):
    calendar = results["calendar_only_regular"]
    for name, mae, window, band in [("temperature_daily", 1.3, 0.85, 0.90), ("temperature_gappy", 1.8, 0.78, 0.90), ("temperature_noisy", 1.6, 0.78, 0.88)]:
        result = results[name]
        assert result["abstention_rate"] <= 0.05, name
        assert result["mae_days"] <= mae, name
        assert result["window_contains_truth"] >= window, name
        assert result["band_contains_truth"] >= band, name
    assert results["temperature_daily"]["mae_days"] < calendar["mae_days"]
    assert results["temperature_daily"]["calendar_only_share"] <= 0.80          # the chart is used whenever it is informative


def test_ovulation_tests_are_the_sharpest_evidence_and_rescue_irregular_cycles(results):
    assert results["tests_only"]["mae_days"] <= 1.1
    assert results["tests_only"]["window_contains_truth"] >= 0.85
    assert results["tests_only"]["band_contains_truth"] >= 0.95
    assert results["temperature_and_tests"]["mae_days"] <= 1.1
    assert results["temperature_and_tests"]["window_contains_truth"] >= 0.86
    rescued = results["irregular_with_tests"]
    assert rescued["abstention_rate"] <= 0.60           # the calendar part is still withheld; the tests are used
    assert rescued["mae_days"] <= 0.6
    assert rescued["window_contains_truth"] >= 0.90


def test_the_rules_numbers_matter_which_is_why_they_are_reviewed_rules():
    matched = evaluate_fertility_archetype(BY_NAME["calendar_only_regular"], WOMEN, SEED, MATCHED_PARAMETERS).summary()
    off = evaluate_fertility_archetype(BY_NAME["calendar_only_regular"], WOMEN, SEED, MATCHED_PARAMETERS.model_copy(update={"luteal_phase_days": 16})).summary()
    assert off["mae_days"] > matched["mae_days"] + 0.4
    assert off["window_contains_truth"] < matched["window_contains_truth"] - 0.2
    assert off["band_contains_truth"] >= 0.9           # the band still tells the truth about the uncertainty


def test_the_fertility_evaluation_is_reproducible():
    first = evaluate_fertility_archetype(BY_NAME["temperature_daily"], 8, SEED).summary()
    assert first == evaluate_fertility_archetype(BY_NAME["temperature_daily"], 8, SEED).summary()
    assert simulate_fertile_woman(BY_NAME["tests_only"], 3) == simulate_fertile_woman(BY_NAME["tests_only"], 3)
    assert simulate_fertile_woman(BY_NAME["tests_only"], 3) != simulate_fertile_woman(BY_NAME["tests_only"], 4)
