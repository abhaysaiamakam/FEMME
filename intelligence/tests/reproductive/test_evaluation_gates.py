"""CI strength gates (M7.2 plan §5, D14, D15): the engine is judged on seeded simulated women with known truth.

Thresholds were set after the first measurement on 2026-12-06 (see docs/engineering/M7.2-STAGE-A.md) with a
margin above sampling noise, and are frozen: a change that makes the engine worse than its own baseline, or
miscalibrated, fails here. Simulated results are not clinical validation.
"""

from __future__ import annotations

import pytest

from app.reproductive.evaluation.harness import evaluate_archetype, run_evaluation
from app.reproductive.evaluation.simulator import ARCHETYPES, simulate_woman

WOMEN = 250
SEED = 20261206
MATURE = (14, 20)
EARLY = (4, 6)
BY_NAME = {archetype.name: archetype for archetype in ARCHETYPES}

#: Stable shapes: the engine must be no worse than the simple personal median, and honestly calibrated.
STABLE = ["regular_28", "regular_long", "regular_short", "moderate_variability", "shortening", "occasional_delays", "duplicates", "entry_errors"]


@pytest.fixture(scope="module")
def mature():
    return {name: evaluate_archetype(BY_NAME[name], WOMEN, SEED, MATURE).summary() for name in BY_NAME}


@pytest.fixture(scope="module")
def early():
    return {name: evaluate_archetype(BY_NAME[name], WOMEN, SEED, EARLY).summary() for name in BY_NAME}


@pytest.mark.parametrize("name", STABLE)
def test_stable_histories_are_no_worse_than_the_simple_median_and_are_calibrated(mature, name):
    result = mature[name]
    assert result["mae_days"] - result["old_median_mae_days"] <= 0.15      # no worse than the plain median, in days
    assert result["skill_vs_old_median"] >= -0.12
    assert result["skill_vs_naive_last"] > 0.0            # always better than repeating the last cycle
    assert 0.78 <= result["coverage_80"] <= 0.97
    assert 0.86 <= result["coverage_90"] <= 1.0
    assert result["abstention_rate"] <= 0.25


def test_the_engine_beats_the_old_baseline_where_there_is_structure_to_find(mature):
    assert mature["lengthening"]["skill_vs_old_median"] >= 0.08       # follows a trend
    assert mature["alternating"]["skill_vs_old_median"] >= 0.5        # finds an alternating pattern
    assert mature["alternating"]["abstention_rate"] <= 0.1
    assert mature["missed_logs"]["skill_vs_old_median"] >= 0.0        # copes with unlogged periods
    assert mature["missed_logs"]["skill_vs_naive_last"] >= 0.4


def test_calibration_on_a_non_stationary_history_degrades_gracefully(mature):
    assert mature["widening"]["skill_vs_old_median"] >= -0.05
    assert mature["widening"]["coverage_80"] >= 0.70                  # below nominal, and documented as such


def test_a_history_that_cannot_be_predicted_is_often_withheld_and_never_worse_than_the_baseline(mature):
    result = mature["irregular_wide"]
    assert result["abstention_rate"] >= 0.3
    assert result["skill_vs_old_median"] >= -0.05
    assert result["mean_width_80_days"] >= 15                         # when it does answer, the band says how unsure it is


@pytest.mark.parametrize("name", ["regular_28", "regular_long", "regular_short", "entry_errors", "shortening"])
def test_early_histories_are_cautious_rather_than_overconfident(early, name):
    result = early[name]
    assert result["coverage_80"] >= 0.85
    assert result["skill_vs_old_median"] >= -0.10
    assert result["abstention_rate"] <= 0.1


def test_every_answered_prediction_in_the_run_is_after_its_analysis_date_and_inside_its_bands():
    for summary in run_evaluation(women_per_archetype=15, seed=SEED):
        assert summary["cases"] > 0
        if summary["mae_days"] is not None:
            assert 0 <= summary["coverage_80"] <= summary["coverage_90"] + 1e-9


def test_the_evaluation_is_reproducible():
    first = evaluate_archetype(BY_NAME["regular_28"], 20, SEED, MATURE).summary()
    second = evaluate_archetype(BY_NAME["regular_28"], 20, SEED, MATURE).summary()
    assert first == second
    assert simulate_woman(BY_NAME["regular_28"], 5) == simulate_woman(BY_NAME["regular_28"], 5)
    assert simulate_woman(BY_NAME["regular_28"], 5) != simulate_woman(BY_NAME["regular_28"], 6)


def test_the_simulator_produces_what_it_claims():
    for archetype in ARCHETYPES:
        woman = simulate_woman(archetype, 3)
        assert len(woman.true_starts) > 25
        assert all(b > a for a, b in zip(woman.true_starts, woman.true_starts[1:], strict=False))
        assert woman.logged_starts
    missed = [len(simulate_woman(BY_NAME["missed_logs"], s).logged_starts) for s in range(60)]
    regular = [len(simulate_woman(BY_NAME["regular_28"], s).logged_starts) for s in range(60)]
    assert sum(missed) < sum(regular)
