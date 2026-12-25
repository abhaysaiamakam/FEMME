"""Worked-value tests for the statistical building blocks, written against surviving mutants (M7.2, TD-77).

Every expected value is derived by hand in the test (a formula or a counted example), never read back from the
code under test. Synthetic numbers only.
"""

from math import ceil, erf, floor, sqrt
from statistics import pstdev

import pytest

from app.reproductive.evidence.assessment import assess_reproductive_evidence
from app.reproductive.prediction.backtest import BacktestPoint
from app.reproductive.prediction.calibration import (
    ConditionalDistribution,
    conditional_distribution,
    silverman_bandwidth,
)
from app.reproductive.prediction.forecasters import (
    AlternatingPattern,
    DriftAdjusted,
    RecencyWeightedMedian,
)
from app.reproductive.prediction.fusion import _sign_test_p_value
from app.reproductive.prediction.policy import evaluate_prediction_eligibility
from tests.reproductive.builders import payload


def hand_bandwidth(sample: list[float]) -> float:
    ordered = sorted(sample)
    n = len(ordered)
    iqr = ordered[min(n - 1, ceil(0.75 * (n - 1)))] - ordered[floor(0.25 * (n - 1))]
    spread = min(pstdev(sample), iqr / 1.34) if iqr > 0 else pstdev(sample)
    return max(1.0, 0.9 * spread * n ** -0.2)


# ---- calibration ----------------------------------------------------------------------------------------------------

def test_a_single_value_has_the_minimum_bandwidth_and_two_values_already_have_a_computed_one():
    assert silverman_bandwidth([27.0]) == 1.0
    two = silverman_bandwidth([0.0, 10.0])               # spread 5 (population sd), iqr 10 / 1.34 = 7.5: the sd is smaller
    assert two == pytest.approx(0.9 * 5.0 * 2 ** -0.2)


@pytest.mark.parametrize("sample", [
    [1, 2, 3, 4, 5, 6, 7, 8, 9],                          # iqr 4 (positions 2 and 6), sd 2.58: the sd is the smaller
    [1, 1, 2, 2, 2, 2, 2, 3, 50],                         # iqr 0.. a heavy tail: positions 2 and 6 are 2 and 2
    [1, 1, 1, 1, 1, 1, 1, 1, 100],                        # iqr 0 gives the sd
    [10, 20, 21, 22, 23, 24, 25, 26, 90, 100],            # iqr well below the sd: the robust spread is used
])
def test_the_bandwidth_follows_the_rule_of_thumb_exactly(sample):
    assert silverman_bandwidth([float(v) for v in sample]) == pytest.approx(hand_bandwidth([float(v) for v in sample]))


def test_a_steady_history_has_exactly_the_one_day_minimum_bandwidth():
    assert silverman_bandwidth([28.0, 28.0, 28.0, 28.0]) == 1.0


def test_the_share_of_the_distribution_still_to_come_is_the_normal_tail_beyond_today():
    # sample of identical values: the kernel is one normal of sd 1.0 around 10; days after day 10 are 11, 12, ...
    result = conditional_distribution([10.0] * 4, elapsed=10)
    tail_beyond_ten = 0.5 * (erf((15.5 - 10) / sqrt(2)) - erf((10.5 - 10) / sqrt(2)))   # P(11 <= day <= 15), the support
    assert result.survivor_mass == pytest.approx(tail_beyond_ten, abs=1e-9)
    # nothing but the days after today can be the answer, the median is one of them, and the support ends five bandwidths out
    assert result.median_days >= 11.0
    assert result.quantile(1.0) == float(ceil(10.0 + 5 * 1.0))


def test_a_quantile_that_lands_exactly_on_a_cumulative_value_takes_that_day():
    distribution = ConditionalDistribution(median_days=0.0, survivor_mass=1.0, _days=(1, 2, 3), _cumulative=(0.25, 0.5, 1.0))
    assert distribution.quantile(0.5) == 2.0
    assert distribution.quantile(0.25) == 1.0
    assert distribution.quantile(0.2500001) == 2.0
    assert distribution.quantile(1.0) == 3.0


# ---- forecasters ---------------------------------------------------------------------------------------------------

def test_recency_weighting_lets_newer_cycles_outweigh_older_ones_and_needs_four_intervals():
    method = RecencyWeightedMedian()
    assert method.forecast([28, 29, 27]) is None
    assert method.forecast([28, 29, 27, 30]) is not None
    # four old 20s and three newer 40s: the plain median is 20, but the newer cycles carry more weight
    # (weights 0.25, 0.31, 0.40, 0.50 | 0.63, 0.79, 1.0: the 20s add to 1.46 of a total 3.89, so the median is a 40)
    assert method.forecast([20, 20, 20, 20, 40, 40, 40]) == 40.0
    assert method.forecast([40, 40, 40, 40, 20, 20, 20]) == 20.0


def test_a_clear_drift_is_extended_by_half_the_slope_or_all_of_it_and_a_noisy_history_is_not_extrapolated():
    rising = [28, 29, 30, 31, 32, 33]                     # slope 1 a cycle, level 33 at the latest cycle
    assert DriftAdjusted().forecast(rising) == pytest.approx(33.5)
    assert DriftAdjusted(damping=1.0).forecast(rising) == pytest.approx(34.0)
    noisy = [28, 36, 29, 37, 30, 38]                      # the change is smaller than the noise: the level of the last four
    assert DriftAdjusted().forecast(noisy) == pytest.approx(33.5)               # median of 29, 37, 30, 38
    assert DriftAdjusted().forecast(rising[:5]) is None


def test_the_alternating_pattern_uses_up_to_three_earlier_same_position_cycles_when_they_exist():
    method = AlternatingPattern()
    assert method.forecast([20, 40, 30, 35, 26, 33]) == 26.0      # same position: 26, 30, 20 -> median 26
    assert method.forecast([20, 40, 30, 35, 26]) is None            # fewer than six intervals


# ---- the fusion's sign test ----------------------------------------------------------------------------------------

def run(actuals_and_errors: list[tuple[int, float]]) -> list[BacktestPoint]:
    return [BacktestPoint(index=i, forecast=28.0 + error, actual=28) for i, (_, error) in enumerate(actuals_and_errors)]


def test_the_sign_test_counts_only_decisive_cycles_and_needs_four_of_them():
    incumbent = [BacktestPoint(index=i, forecast=28.0 + 4.0, actual=28) for i in range(8)]                  # always 4 days off
    better = lambda n: [BacktestPoint(index=i, forecast=28.0 + 1.0, actual=28) for i in range(n)]
    assert _sign_test_p_value(better(4), incumbent) == pytest.approx(1 / 16)       # 4 wins of 4: the smallest allowed record
    assert _sign_test_p_value(better(3), incumbent) == 1.0                           # three decisive cycles are not enough
    assert _sign_test_p_value(better(5), incumbent) == pytest.approx(1 / 32)
    mixed = better(3) + [BacktestPoint(index=3, forecast=28.0 + 9.0, actual=28), BacktestPoint(index=4, forecast=28.0 + 1.0, actual=28)]
    assert _sign_test_p_value(mixed, incumbent) == pytest.approx((5 + 1) / 32)     # 4 wins and 1 loss: P(>= 4 of 5)


def test_equal_errors_are_ties_that_decide_nothing_and_both_directions_of_a_difference_count():
    incumbent = [BacktestPoint(index=i, forecast=30.0, actual=28) for i in range(8)]                          # 2 days off
    ties = [BacktestPoint(index=i, forecast=30.0, actual=28) for i in range(8)]
    assert _sign_test_p_value(ties, incumbent) == 1.0
    worse = [BacktestPoint(index=i, forecast=33.0, actual=28) for i in range(8)]                              # 5 days off: all losses
    assert _sign_test_p_value(worse, incumbent) == 1.0
    mixed = [BacktestPoint(index=i, forecast=29.0 if i < 4 else 30.0, actual=28) for i in range(8)]            # four wins, four ties
    assert _sign_test_p_value(mixed, incumbent) == pytest.approx(1 / 16)
    just_better = [BacktestPoint(index=i, forecast=28.0 + 2.0 - 1.5e-12, actual=28) for i in range(4)]
    assert _sign_test_p_value(just_better, incumbent) == pytest.approx(1 / 16)


# ---- policy ---------------------------------------------------------------------------------------------------------

def test_with_too_few_intervals_the_range_is_still_reported_as_the_difference_between_the_extremes():
    model = payload([28, 31], elapsed=3)
    result = evaluate_prediction_eligibility(model, assess_reproductive_evidence(model))
    assert result.eligible is False and result.interval_range_days == 3


# ---- second round (TD-77): sizes, support, the exact trend limit, the fusion's adoption threshold -------------------

def test_the_bandwidth_rule_holds_for_every_sample_size_so_a_shifted_quantile_position_is_noticed():
    from random import Random

    rng = Random(110)
    for size in range(2, 41):
        sample = [float(rng.choice([rng.randint(20, 35), rng.randint(5, 120)])) for _ in range(size)]
        assert silverman_bandwidth(sample) == pytest.approx(hand_bandwidth(sample)), size


def test_a_period_this_late_that_almost_none_of_her_history_allows_still_leaves_a_tiny_positive_share():
    # support of the smoothed distribution ends at day 15 (ten plus five bandwidths); today is day 16, so only the two
    # days after it are scored and what remains is vanishingly small but not zero
    result = conditional_distribution([10.0] * 4, elapsed=16)
    assert 0.0 < result.survivor_mass < 1e-9
    assert result.median_days in (17.0, 18.0)


def test_a_trend_exactly_at_the_three_day_minimum_is_followed_and_one_just_below_the_noise_limit_is_not():
    on_the_limit = [28, 28, 29, 29, 30, 30, 31]              # slope 0.5, total change exactly 3.0 days, noise limit 2.97
    assert DriftAdjusted().forecast(on_the_limit) == pytest.approx(31.25)
    assert DriftAdjusted().forecast([31, 31, 34, 29, 24, 30]) == pytest.approx(27.0 + 2 / 3, abs=1e-9)    # 3.33 days clears 3.0 and 2 x noise


def test_a_challenger_is_trusted_only_when_it_beats_the_median_by_more_than_a_fifth(monkeypatch):
    from app.reproductive.prediction import fusion
    from app.reproductive.prediction.forecasters import INCUMBENT

    series = [28, 30, 26, 29, 27, 31, 25, 30, 28, 29, 27, 30]
    earlier = {i: (series[i], INCUMBENT.forecast(series[:i])) for i in range(3, len(series))}

    class Shrinks:
        model_id, version, min_intervals = "stub_challenger", "1.0.0", 1

        def __init__(self, ratio: float) -> None:
            self.ratio = ratio

        def forecast(self, intervals):
            index = len(intervals)
            if index not in earlier:
                return 28.0
            actual, medianish = earlier[index]
            return actual - (actual - medianish) * self.ratio        # error exactly `ratio` times the median's error

    def adopted(ratio: float) -> bool:
        monkeypatch.setattr(fusion, "CHALLENGER_FORECASTERS", (Shrinks(ratio),))
        return len(fusion.fused_forecast(series).contributions) > 1

    assert adopted(0.5) and adopted(0.79)
    assert not adopted(0.80)             # exactly a fifth better is not "more than" a fifth
    assert not adopted(0.81) and not adopted(1.0)


def test_a_decision_that_is_one_part_in_a_trillion_still_counts_and_smaller_differences_do_not():
    incumbent = [BacktestPoint(index=i, forecast=30.0, actual=28) for i in range(8)]           # 2 days off
    four_better_one_slightly_worse = [BacktestPoint(index=i, forecast=29.0, actual=28) for i in range(4)] + [BacktestPoint(index=4, forecast=30.0 + 1.5e-12, actual=28)]
    assert _sign_test_p_value(four_better_one_slightly_worse, incumbent) == pytest.approx(6 / 32)    # four wins, one loss
    four_better_one_tied = [BacktestPoint(index=i, forecast=29.0, actual=28) for i in range(4)] + [BacktestPoint(index=4, forecast=30.0 + 5e-13, actual=28)]
    assert _sign_test_p_value(four_better_one_tied, incumbent) == pytest.approx(1 / 16)
