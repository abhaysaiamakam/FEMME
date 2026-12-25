"""Distribution-free uncertainty from her own residuals (split-conformal, M7.2 D6).

A band at level L is built so that, if her future cycles behave like her recorded ones (exchangeable), the
true interval falls inside it with probability at least L. That is the only claim made; it is reported as
a coverage level, never as a probability of being right, and it is widened, with the basis stated, when her
history is too short to support it.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from fractions import Fraction
from math import ceil, erf, floor, sqrt
from statistics import median, pstdev

from app.reproductive.contracts.outputs import CalibrationBasis


@dataclass(frozen=True)
class ResidualBand:
    """Signed offsets (days) to add to a forecast interval, at a nominal level."""

    level: float
    lower_offset: float
    upper_offset: float
    widened: bool


def conformal_band(residuals: Sequence[float], level: float) -> ResidualBand:
    """Two-sided split-conformal band from signed residuals (actual minus forecast)."""

    if not residuals:
        raise ValueError("At least one residual is required.")
    if not 0 < level < 1:
        raise ValueError("Level must be between 0 and 1.")

    ordered = sorted(residuals)
    count = len(ordered)
    # Exact arithmetic: with floats, (n + 1) * 0.05 can land just below an integer and silently widen the band.
    exact_level = Fraction(str(level))
    alpha = 1 - exact_level
    low_rank = floor((count + 1) * alpha / 2)
    high_rank = ceil((count + 1) * (1 - alpha / 2))

    spread = float(median(abs(value) for value in ordered))
    margin = max(1.0, spread)
    widened = False

    if low_rank >= 1:
        lower = ordered[low_rank - 1]
    else:
        lower = ordered[0] - margin
        widened = True

    if high_rank <= count:
        upper = ordered[high_rank - 1]
    else:
        upper = ordered[-1] + margin
        widened = True

    return ResidualBand(level=level, lower_offset=float(lower), upper_offset=float(upper), widened=widened)


def calibration_basis(rolling_residual_count: int, widened: bool, minimum_rolling: int) -> CalibrationBasis:
    if widened:
        return CalibrationBasis.WIDENED_SMALL_SAMPLE
    if rolling_residual_count >= minimum_rolling:
        return CalibrationBasis.ROLLING_ORIGIN
    return CalibrationBasis.LEAVE_ONE_OUT


def leave_one_out_residuals(intervals: Sequence[int]) -> list[float]:
    """Residuals of the median baseline predicting each interval from all the others (small histories)."""

    if len(intervals) < 3:
        return []
    return [
        float(intervals[index] - median(list(intervals[:index]) + list(intervals[index + 1:])))
        for index in range(len(intervals))
    ]


@dataclass(frozen=True)
class ConditionalDistribution:
    """Her smoothed predictive distribution of the interval, conditioned on the days already elapsed.

    Built from her own residuals with a Gaussian kernel (Silverman bandwidth, at least one day), then cut at the
    days that have passed without a period starting. `survivor_mass` is the share of her predictive distribution
    that lies beyond today: when it is tiny, today is later than her history supports and nothing is estimated.
    """

    median_days: float
    survivor_mass: float
    _days: tuple[int, ...]
    _cumulative: tuple[float, ...]

    def quantile(self, probability: float) -> float:
        for day, cumulative in zip(self._days, self._cumulative, strict=True):
            if cumulative >= probability - 1e-12:
                return float(day)
        return float(self._days[-1])


def silverman_bandwidth(sample: Sequence[float]) -> float:
    count = len(sample)
    if count < 2:
        return 1.0
    ordered = sorted(sample)
    iqr = ordered[min(count - 1, ceil(0.75 * (count - 1)))] - ordered[floor(0.25 * (count - 1))]
    spread = min(pstdev(sample), iqr / 1.34) if iqr > 0 else pstdev(sample)
    return max(1.0, 0.9 * spread * count ** -0.2)


def conditional_distribution(sample: Sequence[float], elapsed: int) -> ConditionalDistribution:
    if not sample:
        raise ValueError("A sample is required.")
    bandwidth = silverman_bandwidth(sample)
    last_day = ceil(max(sample) + 5 * bandwidth)
    days = list(range(elapsed + 1, max(last_day, elapsed + 2) + 1))

    def cell(day: int, centre: float) -> float:
        high = (day + 0.5 - centre) / (bandwidth * sqrt(2))
        low = (day - 0.5 - centre) / (bandwidth * sqrt(2))
        return 0.5 * (erf(high) - erf(low))

    masses = [sum(cell(day, centre) for centre in sample) for day in days]
    beyond = sum(masses)
    mass = beyond / len(sample)
    if beyond <= 0:
        return ConditionalDistribution(median_days=float(elapsed + 1), survivor_mass=0.0, _days=(elapsed + 1,), _cumulative=(1.0,))
    running = 0.0
    cumulative: list[float] = []
    for value in masses:
        running += value / beyond
        cumulative.append(running)
    distribution = ConditionalDistribution(
        median_days=0.0, survivor_mass=mass, _days=tuple(days), _cumulative=tuple(cumulative),
    )
    return ConditionalDistribution(
        median_days=distribution.quantile(0.5), survivor_mass=mass, _days=tuple(days), _cumulative=tuple(cumulative),
    )
