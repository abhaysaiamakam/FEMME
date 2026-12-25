"""M11.3 stage A: every method against hand-worked values and a deliberately naive reference written here.

All numbers, including every significance level and minimum, are synthetic test data.
"""

from __future__ import annotations

import random
from fractions import Fraction
from itertools import combinations
from math import comb
from pathlib import Path

import pytest

from app.cross_condition import methods
from app.cross_condition.methods import Verdict

ALPHA = "0.05"


def naive_binomial_p(k: int, n: int, p: Fraction) -> Fraction:
    chance = [comb(n, i) * p**i * (1 - p) ** (n - i) for i in range(n + 1)]
    return sum((value for value in chance if value <= chance[k]), Fraction(0))


def naive_tail_at_least(k: int, n: int, p: Fraction) -> Fraction:
    return sum((comb(n, i) * p**i * (1 - p) ** (n - i) for i in range(k, n + 1)), Fraction(0))


def naive_fisher(a: int, n: int, b: int, m: int) -> Fraction:
    yes = a + b
    tables = {k: Fraction(comb(n, k) * comb(m, yes - k), comb(n + m, yes)) for k in range(n + 1) if 0 <= yes - k <= m}
    return sum((value for value in tables.values() if value <= tables[a]), Fraction(0))


def naive_rank_sum_p(first: list[float], second: list[float]) -> Fraction:
    pooled = first + second
    ranks = [Fraction(sum(1 for y in pooled if y < x) * 2 + sum(1 for y in pooled if y == x) + 1, 2) for x in pooled]
    centre = Fraction(len(first) * (len(pooled) + 1), 2)
    observed = sum(ranks[: len(first)])
    splits = list(combinations(range(len(pooled)), len(first)))
    extreme = sum(1 for split in splits if abs(sum(ranks[i] for i in split) - centre) >= abs(observed - centre))
    return Fraction(extreme, len(splits))


class TestFrequency:
    def test_counts_rates_and_denominators(self):
        result = methods.frequency([0, 2, 1, 0, 5])
        assert (result.periods, result.total, result.periods_with_any, result.mean, result.median, result.minimum, result.maximum) == (5, 8, 3, Fraction(8, 5), 1.0, 0, 5)

    def test_no_period_means_no_rate(self):
        assert methods.frequency([]) is None

    @pytest.mark.parametrize("bad", [[-1], [1.5], [True]])
    def test_refuses_what_is_not_a_count(self, bad):
        with pytest.raises(ValueError):
            methods.frequency(bad)


class TestAgainstExposure:
    def test_hand_worked_five_of_five_in_half_the_days(self):
        result = methods.against_exposure(5, 5, 50, 100, alpha="0.1", min_events=1)
        assert result.p_value == Fraction(2, 32)
        assert (result.observed, result.expected, result.verdict) == (Fraction(1), Fraction(1, 2), Verdict.MORE_THAN_EXPECTED)

    def test_the_level_given_decides_and_the_edge_counts(self):
        assert methods.against_exposure(5, 5, 50, 100, alpha=Fraction(1, 16), min_events=1).verdict is Verdict.MORE_THAN_EXPECTED
        assert methods.against_exposure(5, 5, 50, 100, alpha=Fraction(1, 17), min_events=1).verdict is Verdict.NO_CLEAR_DIFFERENCE

    def test_fewer_than_expected_is_said_too(self):
        assert methods.against_exposure(0, 12, 50, 100, alpha=ALPHA, min_events=1).verdict is Verdict.LESS_THAN_EXPECTED

    def test_is_measured_against_the_days_not_against_one_half(self):
        # 6 of 8 event days in a window: unremarkable if the window is 3/4 of the days, striking if it is 1/10
        assert methods.against_exposure(6, 8, 75, 100, alpha=ALPHA, min_events=1).verdict is Verdict.NO_CLEAR_DIFFERENCE
        assert methods.against_exposure(6, 8, 10, 100, alpha=ALPHA, min_events=1).verdict is Verdict.MORE_THAN_EXPECTED

    def test_agrees_with_the_naive_reference(self):
        rng = random.Random(1)
        for _ in range(200):
            days = rng.randint(4, 60)
            days_in = rng.randint(1, days - 1)
            total = rng.randint(1, min(days, 25))
            inside = rng.randint(max(0, total - (days - days_in)), min(total, days_in))
            result = methods.against_exposure(inside, total, days_in, days, alpha=ALPHA, min_events=1)
            assert result.p_value == naive_binomial_p(inside, total, Fraction(days_in, days))

    def test_the_interval_holds_the_stated_tail_on_each_side(self):
        rng = random.Random(2)
        step = Fraction(1, 1 << methods.INTERVAL_STEPS)
        for _ in range(40):
            n = rng.randint(1, 30)
            k = rng.randint(0, n)
            low, high = methods.clopper_pearson(k, n, Fraction(1, 20))
            assert 0 <= low <= Fraction(k, n) <= high <= 1
            if k > 0:
                # at the lower bound "k or more" is still too unlikely; one step above it is not
                assert naive_tail_at_least(k, n, low) <= Fraction(1, 40) < naive_tail_at_least(k, n, low + step)
            else:
                assert low == 0
            if k < n:
                assert 1 - naive_tail_at_least(k + 1, n, high) < Fraction(1, 40)
                assert 1 - naive_tail_at_least(k + 1, n, high - step) >= Fraction(1, 40)
            else:
                assert high == 1

    def test_not_enough_data(self):
        for args, minimum in (((1, 2, 10, 100), 3), ((0, 0, 10, 100), 1), ((0, 5, 0, 100), 1), ((5, 5, 100, 100), 1)):
            result = methods.against_exposure(*args, alpha=ALPHA, min_events=minimum)
            assert (result.verdict, result.p_value, result.interval) == (Verdict.NOT_ENOUGH_DATA, None, None), args
        assert methods.against_exposure(1, 3, 10, 100, alpha=ALPHA, min_events=3).verdict is not Verdict.NOT_ENOUGH_DATA

    @pytest.mark.parametrize("args", [(3, 2, 10, 100), (1, 2, 101, 100), (5, 6, 4, 100), (0, 9, 95, 100), (-1, 2, 10, 100)])
    def test_refuses_counts_that_contradict_each_other(self, args):
        with pytest.raises(ValueError):
            methods.against_exposure(*args, alpha=ALPHA, min_events=1)


class TestTrend:
    def test_directions_and_the_exact_p_value(self):
        up = methods.trend([1, 2, 3, 4, 5, 6], alpha=ALPHA, min_points=4)
        assert (up.verdict, up.slope, up.p_value) == (Verdict.INCREASING, 1.0, Fraction(2, 720))
        down = methods.trend([60, 50, 40, 30, 20, 10], alpha=ALPHA, min_points=4)
        assert (down.verdict, down.slope) == (Verdict.DECREASING, -10.0)

    def test_flat_or_mixed_is_no_clear_change(self):
        assert methods.trend([3, 3, 3, 3, 3, 3], alpha=ALPHA, min_points=4).verdict is Verdict.NO_CLEAR_CHANGE
        assert methods.trend([2, 5, 1, 6, 2, 4], alpha=ALPHA, min_points=4).verdict is Verdict.NO_CLEAR_CHANGE

    def test_the_minimum_comes_from_the_caller(self):
        assert methods.trend([1, 2, 3, 4, 5, 6], alpha=ALPHA, min_points=7).verdict is Verdict.NOT_ENOUGH_DATA
        assert methods.trend([1], alpha=ALPHA, min_points=1).verdict is Verdict.NOT_ENOUGH_DATA
        assert methods.trend(list(range(methods.MAX_SERIES)), alpha=ALPHA, min_points=1).verdict is Verdict.INCREASING


class TestCompareShares:
    def test_hand_worked_three_of_three_against_none_of_three(self):
        result = methods.compare_shares(0, 3, 3, 3, alpha="0.2", min_per_group=1)
        assert (result.p_value, result.difference, result.ratio, result.verdict) == (Fraction(1, 10), Fraction(1), None, Verdict.HIGHER)
        assert methods.compare_shares(3, 3, 0, 3, alpha="0.2", min_per_group=1).verdict is Verdict.LOWER
        assert methods.compare_shares(0, 3, 3, 3, alpha=ALPHA, min_per_group=1).verdict is Verdict.NO_CLEAR_DIFFERENCE

    def test_agrees_with_the_naive_reference(self):
        rng = random.Random(3)
        for _ in range(200):
            n, m = rng.randint(1, 25), rng.randint(1, 25)
            a, b = rng.randint(0, n), rng.randint(0, m)
            result = methods.compare_shares(a, n, b, m, alpha=ALPHA, min_per_group=1)
            assert result.p_value == naive_fisher(a, n, b, m)
            assert result.ratio == (Fraction(b, m) / Fraction(a, n) if a else None)

    def test_small_groups_and_contradictions(self):
        assert methods.compare_shares(1, 2, 5, 9, alpha=ALPHA, min_per_group=3).verdict is Verdict.NOT_ENOUGH_DATA
        with pytest.raises(ValueError):
            methods.compare_shares(4, 3, 1, 3, alpha=ALPHA, min_per_group=1)


class TestCompareValues:
    def test_hand_worked_two_separate_groups(self):
        result = methods.compare_values([1, 2, 3], [4, 5, 6], alpha="0.2", min_per_group=2)
        assert (result.p_value, result.superiority, result.shift, result.first_median, result.second_median, result.verdict) == (Fraction(1, 10), Fraction(1), 3.0, 2.0, 5.0, Verdict.HIGHER)
        assert methods.compare_values([4, 5, 6], [1, 2, 3], alpha="0.2", min_per_group=2).verdict is Verdict.LOWER

    def test_agrees_with_the_naive_reference_with_ties(self):
        rng = random.Random(4)
        for _ in range(150):
            first = [rng.randint(0, 5) for _ in range(rng.randint(1, 6))]
            second = [rng.randint(0, 5) for _ in range(rng.randint(1, 6))]
            result = methods.compare_values(first, second, alpha=ALPHA, min_per_group=1)
            assert result.p_value == naive_rank_sum_p(first, second), (first, second)

    def test_the_interval_is_the_order_statistics_the_exact_distribution_gives(self):
        # 5 against 5 at 0.05: the critical U is 2 (textbook), so the interval runs from the 3rd to the 23rd difference
        first, second = [1, 2, 3, 4, 5], [11, 13, 15, 17, 19]
        differences = sorted(b - a for a in first for b in second)
        result = methods.compare_values(first, second, alpha=ALPHA, min_per_group=1)
        assert result.interval == (differences[2], differences[-3])
        # 3 against 3 cannot give an interval at this level
        assert methods.compare_values([1, 2, 3], [4, 5, 6], alpha=ALPHA, min_per_group=1).interval is None

    def test_small_or_empty_groups(self):
        for first, second, minimum in (([1], [2, 3], 2), ([], [1], 1), ([1], [], 1)):
            assert methods.compare_values(first, second, alpha=ALPHA, min_per_group=minimum).verdict is Verdict.NOT_ENOUGH_DATA


class TestTooLarge:
    def test_over_a_cost_limit_says_too_large_never_not_enough_data(self):
        over = [
            methods.against_exposure(0, methods.MAX_BINOMIAL_N + 1, 1, 10**6, alpha=ALPHA, min_events=1),
            methods.trend(list(range(methods.MAX_SERIES + 1)), alpha=ALPHA, min_points=1),
            methods.compare_shares(0, methods.MAX_FISHER_N, 0, 1, alpha=ALPHA, min_per_group=1),
            methods.compare_values(list(range(methods.MAX_GROUP + 1)), [1], alpha=ALPHA, min_per_group=1),
            methods.compare_values([1], list(range(methods.MAX_GROUP + 1)), alpha=ALPHA, min_per_group=1),
        ]
        assert {result.verdict for result in over} == {Verdict.TOO_LARGE}
        assert [result.p_value for result in over] == [None] * len(over)


class TestSafeguards:
    @pytest.mark.parametrize("alpha", [0, 1, -0.1, 2])
    def test_a_significance_level_outside_zero_to_one_is_refused(self, alpha):
        with pytest.raises(ValueError):
            methods.trend([1, 2, 3], alpha=alpha, min_points=2)

    @pytest.mark.parametrize("minimum", [0, -1, 1.5, True])
    def test_a_minimum_must_be_a_whole_number_of_at_least_one(self, minimum):
        with pytest.raises(ValueError):
            methods.trend([1, 2, 3], alpha=ALPHA, min_points=minimum)

    def test_no_threshold_has_a_default(self):
        with pytest.raises(TypeError):
            methods.against_exposure(1, 2, 3, 10)
        with pytest.raises(TypeError):
            methods.compare_shares(1, 2, 3, 10)
        with pytest.raises(TypeError):
            methods.trend([1, 2, 3])

    def test_the_module_has_no_randomness_clock_or_causal_word(self):
        source = Path(methods.__file__).read_text(encoding="utf-8")
        for banned in ("import time", "datetime", "numpy", "SystemRandom", "random.seed"):
            assert banned not in source
        assert not [name for name in (item.value for item in Verdict) if any(word in name for word in ("CAUS", "DUE", "RISK", "NORMAL"))]


class TestEdges:
    def test_a_trend_exactly_at_the_level_counts(self):
        # five rising values: p = 2/120 = 1/60
        values = [1, 2, 3, 4, 5]
        assert methods.trend(values, alpha=Fraction(1, 60), min_points=2).verdict is Verdict.INCREASING
        assert methods.trend(values, alpha=Fraction(1, 61), min_points=2).verdict is Verdict.NO_CLEAR_CHANGE

    def test_either_group_below_the_minimum_stops_a_comparison(self):
        for args in ((1, 2, 5, 9), (5, 9, 1, 2)):
            assert methods.compare_shares(*args, alpha=ALPHA, min_per_group=3).verdict is Verdict.NOT_ENOUGH_DATA

    def test_the_interval_takes_the_right_order_statistics_when_no_two_differences_are_equal(self):
        first, second = [0, 1, 3, 7, 15], [100, 140, 200, 290, 410]
        differences = sorted(b - a for a in first for b in second)
        assert len(set(differences)) == len(differences)
        result = methods.compare_values(first, second, alpha=ALPHA, min_per_group=1)
        assert result.interval == (differences[2], differences[22])

    def test_a_tied_pair_counts_as_half(self):
        assert methods.compare_values([1, 1], [1, 1], alpha=ALPHA, min_per_group=1).superiority == Fraction(1, 2)
        assert methods.compare_values([1, 2], [2, 3], alpha=ALPHA, min_per_group=1).superiority == Fraction(7, 8)
