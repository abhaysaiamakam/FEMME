"""Strength gates for the cycle analytics on seeded synthetic cohorts (M7.3 plan section 5, D14).

The numbers below were set after the first measurement (stage A results report, at the owner's alpha of 0.05) with a
margin for sampling noise, and are frozen: a change that lowers them fails the build. They describe simulated women; they are not clinical validation.
"""

import pytest

from app.reproductive.analytics.contracts import PatternKind
from app.reproductive.analytics.evaluation import (
    evaluate_cycle_pattern,
    evaluate_spotting,
    evaluate_trend,
)

CASES = 400


def test_a_history_without_a_trend_is_called_a_trend_no_more_often_than_the_stated_alpha_allows():
    # exact test: the long-run false-alarm rate is at most alpha = 0.05; sampling noise at 400 cases is about 1 point
    for cycles in (8, 12, 24):
        cell = evaluate_trend(0.0, cycles, CASES, seed=100 + cycles)
        assert cell.clear_rate <= 0.05 + 0.04, (cycles, cell)


@pytest.mark.parametrize("slope, cycles, floor", [(0.4, 24, 0.97), (0.6, 12, 0.93), (1.0, 8, 0.78), (1.0, 12, 0.99), (0.2, 24, 0.93)])
def test_a_planted_lengthening_or_shortening_is_found_with_a_stated_power_and_never_in_the_wrong_direction(slope, cycles, floor):
    for sign in (1, -1):
        cell = evaluate_trend(sign * slope, cycles, CASES, seed=7)
        assert cell.clear_rate >= floor, (sign, cell)
        assert cell.correct_direction_rate == cell.clear_rate, (sign, cell)           # a wrong-direction call never happens


@pytest.mark.parametrize("kind", [PatternKind.RECURRING_SHORT_CYCLES, PatternKind.RECURRING_LONG_CYCLES])
def test_planted_recurring_short_or_long_cycles_are_found_and_pattern_free_histories_raise_no_false_alarm(kind):
    assert evaluate_cycle_pattern(kind, True, CASES, seed=21, shift=14).detection_rate >= 0.97
    assert evaluate_cycle_pattern(kind, True, CASES, seed=21, shift=10).detection_rate >= 0.90
    assert evaluate_cycle_pattern(kind, False, CASES, seed=22).detection_rate <= 0.01
    assert evaluate_cycle_pattern(kind, False, CASES, seed=23, sd=4.0).detection_rate <= 0.03


def test_recurring_spotting_is_found_when_it_recurs_in_five_of_nine_cycles_and_rarely_invented_from_scatter():
    assert evaluate_spotting(True, CASES, seed=31, recurring_cycles=5).detection_rate >= 0.97
    assert evaluate_spotting(True, CASES, seed=31, recurring_cycles=6).detection_rate >= 0.99
    assert evaluate_spotting(False, CASES, seed=32).detection_rate <= 0.04          # 25% of cycles with scattered spotting
