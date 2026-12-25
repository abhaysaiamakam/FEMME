"""Interval forecasters: pure functions from her past start-to-start intervals to the next one.

Each forecaster declares the least evidence it needs and returns None when it cannot forecast: it never
guesses. They share one signature so the backtest can replay any of them on her earlier cycles.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from statistics import fmean, median
from typing import Protocol

from app.reproductive.prediction.features import theil_sen_slope


class IntervalForecaster(Protocol):
    @property
    def model_id(self) -> str: ...

    @property
    def version(self) -> str: ...

    @property
    def min_intervals(self) -> int: ...

    def forecast(self, intervals: Sequence[int]) -> float | None: ...


def weighted_median(values: Sequence[float], weights: Sequence[float]) -> float:
    """Weighted median; ties between two middle values average them (so equal weights equal `median`)."""

    pairs = sorted(zip(values, weights), key=lambda pair: pair[0])
    total = sum(weight for _, weight in pairs)
    half = total / 2.0
    running = 0.0
    for index, (value, weight) in enumerate(pairs):
        running += weight
        if running > half + 1e-12:
            return float(value)
        if abs(running - half) <= 1e-12:
            return (value + pairs[index + 1][0]) / 2.0
    return float(pairs[-1][0])


@dataclass(frozen=True)
class LastInterval:
    """Naive baseline: next interval equals the last one. Used only to judge the others."""

    model_id: str = "naive_last_interval"
    version: str = "1.0.0"
    min_intervals: int = 1

    def forecast(self, intervals: Sequence[int]) -> float | None:
        return float(intervals[-1]) if len(intervals) >= self.min_intervals else None


@dataclass(frozen=True)
class MeanAll:
    """Naive baseline: her average interval."""

    model_id: str = "naive_mean_interval"
    version: str = "1.0.0"
    min_intervals: int = 2

    def forecast(self, intervals: Sequence[int]) -> float | None:
        return float(fmean(intervals)) if len(intervals) >= self.min_intervals else None


@dataclass(frozen=True)
class MedianRecent:
    """The personal statistical baseline of M0: the median of her most recent intervals."""

    model_id: str = "personal_median_recent"
    version: str = "1.0.0"
    min_intervals: int = 3
    window: int = 6

    def forecast(self, intervals: Sequence[int]) -> float | None:
        if len(intervals) < self.min_intervals:
            return None
        return float(median(intervals[-self.window:]))


@dataclass(frozen=True)
class RecencyWeightedMedian:
    """Weighted median over a longer window, newer cycles counting more (half-life in cycles)."""

    model_id: str = "personal_recency_weighted_median"
    version: str = "1.0.0"
    min_intervals: int = 4
    window: int = 12
    half_life_cycles: float = 3.0

    def forecast(self, intervals: Sequence[int]) -> float | None:
        if len(intervals) < self.min_intervals:
            return None
        recent = list(intervals[-self.window:])
        count = len(recent)
        weights = [0.5 ** ((count - 1 - index) / self.half_life_cycles) for index in range(count)]
        return weighted_median([float(value) for value in recent], weights)


@dataclass(frozen=True)
class DriftAdjusted:
    """Robust trend extrapolation for cycles that are lengthening or shortening.

    The level at the latest cycle comes from a Theil-Sen line (so a single outlier cannot tilt it) and the
    forecast adds `damping` times the slope: 0.5 is cautious, 1.0 continues the trend in full. When the trend is
    within her noise it returns the recent level, so on a stable history it equals the median of her last four
    cycles and cannot add error by chasing noise. Whether either variant is trusted is decided by the backtest.
    """

    model_id: str = "personal_drift_damped"
    version: str = "1.0.0"
    min_intervals: int = 6
    window: int = 10
    level_window: int = 4
    damping: float = 0.5
    noise_factor: float = 2.0
    min_total_days: float = 3.0

    def forecast(self, intervals: Sequence[int]) -> float | None:
        if len(intervals) < self.min_intervals:
            return None
        window = [float(value) for value in intervals[-self.window:]]
        count = len(window)
        slope = theil_sen_slope(window)
        centre = float(median(window))
        noise = 1.4826 * float(median(abs(value - centre) for value in window))
        total = abs(slope) * (count - 1)
        if total < max(self.min_total_days, self.noise_factor * noise):
            return float(median(window[-self.level_window:]))
        intercept = float(median(value - slope * index for index, value in enumerate(window)))
        level_now = intercept + slope * (count - 1)
        return level_now + self.damping * slope


@dataclass(frozen=True)
class AlternatingPattern:
    """For histories whose cycles alternate (long, short, long, ...): the median of her last same-parity cycles.

    Only ever earns weight if, on her own earlier cycles, it beat the plain median: on a history that does not
    alternate it loses the comparison and is ignored.
    """

    model_id: str = "personal_alternating_pattern"
    version: str = "1.0.0"
    min_intervals: int = 6
    lags: int = 3

    def forecast(self, intervals: Sequence[int]) -> float | None:
        if len(intervals) < self.min_intervals:
            return None
        same_parity = [float(intervals[-2 * step]) for step in range(1, self.lags + 1) if len(intervals) >= 2 * step]
        return float(median(same_parity)) if len(same_parity) >= 2 else None


NAIVE_BASELINE = LastInterval()
INCUMBENT = MedianRecent()
CHALLENGER_FORECASTERS: tuple[IntervalForecaster, ...] = (
    RecencyWeightedMedian(),
    DriftAdjusted(),
    DriftAdjusted(model_id="personal_drift_linear", damping=1.0),
    AlternatingPattern(),
    LastInterval(),
    MeanAll(),
)
