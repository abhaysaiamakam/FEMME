"""Independent reference implementations, written to share no code with the engine.

The engine's statistics are compared with deliberately simple brute-force versions on random inputs, so a
mistake in a clever implementation cannot hide behind itself.
"""

from __future__ import annotations

from random import Random

import pytest

from app.reproductive.prediction.backtest import rolling_origin
from app.reproductive.prediction.calibration import (
    conditional_distribution,
    conformal_band,
    leave_one_out_residuals,
)
from app.reproductive.prediction.features import mad, theil_sen_slope
from app.reproductive.prediction.forecasters import MedianRecent, weighted_median


def ref_median(values):
    ordered = sorted(values)
    middle = len(ordered) // 2
    return ordered[middle] if len(ordered) % 2 else (ordered[middle - 1] + ordered[middle]) / 2


def ref_mad(values):
    centre = ref_median(values)
    return ref_median([abs(v - centre) for v in values])


def ref_theil_sen(values):
    slopes = []
    for i in range(len(values)):
        for j in range(i + 1, len(values)):
            slopes.append((values[j] - values[i]) / (j - i))
    return ref_median(slopes) if slopes else 0.0


def ref_weighted_median(values, weights):
    """By definition: the smallest value whose cumulative weight reaches half; an exact tie averages with the next."""

    pairs = sorted(zip(values, weights, strict=True))
    total = sum(weights)
    running = 0.0
    for index, (value, weight) in enumerate(pairs):
        running += weight
        if abs(running * 2 - total) < 1e-9:
            return (value + pairs[index + 1][0]) / 2
        if running * 2 > total:
            return value
    return pairs[-1][0]


def ref_conformal(residuals, level):
    # Definition with exact rational arithmetic: ranks floor((n+1)*a/2) and ceil((n+1)*(1-a/2)).
    from fractions import Fraction
    from math import ceil, floor
    n = len(residuals)
    alpha = 1 - Fraction(str(level))
    low = floor((n + 1) * alpha / 2)
    high = ceil((n + 1) * (1 - alpha / 2))
    ordered = sorted(residuals)
    margin = max(1.0, ref_median([abs(v) for v in ordered]))
    lower = ordered[low - 1] if low >= 1 else ordered[0] - margin
    upper = ordered[high - 1] if high <= n else ordered[-1] + margin
    return lower, upper


@pytest.mark.parametrize("seed", range(60))
def test_robust_statistics_match_the_reference(seed):
    rng = Random(seed)
    values = [rng.randint(15, 60) for _ in range(rng.randint(3, 25))]
    assert mad(values) == pytest.approx(ref_mad(values))
    assert theil_sen_slope(values) == pytest.approx(ref_theil_sen(values))


@pytest.mark.parametrize("seed", range(60))
def test_weighted_median_matches_the_definition(seed):
    rng = Random(seed)
    count = rng.randint(1, 15)
    values = [float(rng.randint(15, 60)) for _ in range(count)]
    weights = [rng.choice([1.0, 2.0, 3.0, 0.5]) for _ in range(count)]
    assert weighted_median(values, weights) == pytest.approx(ref_weighted_median(values, weights))


@pytest.mark.parametrize("seed", range(80))
@pytest.mark.parametrize("level", [0.5, 0.8, 0.9, 0.95])
def test_conformal_band_matches_the_exact_definition(seed, level):
    rng = Random(seed)
    residuals = [rng.uniform(-8, 8) for _ in range(rng.randint(1, 40))]
    band = conformal_band(residuals, level)
    lower, upper = ref_conformal(residuals, level)
    assert band.lower_offset == pytest.approx(lower)
    assert band.upper_offset == pytest.approx(upper)


def test_conformal_ranks_are_exact_at_the_float_trap():
    # (19 + 1) * 0.05 is 0.9999999999999999 in floating point; the exact rank is 1 and the band must not widen.
    residuals = [float(v) for v in range(-9, 10)]
    assert not conformal_band(residuals, 0.9).widened


@pytest.mark.parametrize("seed", range(40))
def test_rolling_origin_matches_a_plain_loop(seed):
    rng = Random(seed)
    series = [rng.randint(20, 40) for _ in range(rng.randint(4, 20))]
    expected = []
    for k in range(3, len(series)):
        expected.append((k, ref_median(series[:k][-6:]), series[k]))
    got = [(p.index, p.forecast, p.actual) for p in rolling_origin(MedianRecent(), series)]
    assert got == expected


@pytest.mark.parametrize("seed", range(40))
def test_leave_one_out_matches_a_plain_loop(seed):
    rng = Random(seed)
    series = [rng.randint(20, 40) for _ in range(rng.randint(3, 15))]
    expected = [series[i] - ref_median(series[:i] + series[i + 1:]) for i in range(len(series))]
    assert leave_one_out_residuals(series) == pytest.approx(expected)


@pytest.mark.parametrize("seed", range(40))
def test_conditional_distribution_is_a_proper_cut_of_the_smoothed_distribution(seed):
    rng = Random(seed)
    sample = [rng.uniform(22, 36) for _ in range(rng.randint(3, 20))]
    elapsed = rng.randint(0, 30)
    cut = conditional_distribution(sample, elapsed)
    assert 0 <= cut.survivor_mass <= 1 + 1e-9
    assert cut.median_days > elapsed
    assert elapsed < cut.quantile(0.1) <= cut.quantile(0.5) <= cut.quantile(0.9)
    later = conditional_distribution(sample, elapsed + 3)
    assert later.survivor_mass <= cut.survivor_mass + 1e-9      # waiting longer can only leave less of the distribution
    assert later.median_days >= cut.median_days - 1e-9
