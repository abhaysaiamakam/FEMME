"""Fusing the forecasters by how well each would have predicted her own earlier cycles.

Her plain recent median is the incumbent. Any other forecaster, including the naive baselines, earns weight only
by beating the incumbent clearly on her own earlier cycles, with enough test points and on most of them; with
too little history to tell, the incumbent alone is used. Weights come from her backtest error, never from
engagement, and the selection is deliberately hard to satisfy so that noise cannot buy influence.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from math import comb

from app.reproductive.prediction.backtest import (
    MIN_TRAIN_INTERVALS,
    BacktestPoint,
    mean_absolute_error,
    rolling_origin,
)
from app.reproductive.prediction.forecasters import (
    CHALLENGER_FORECASTERS,
    INCUMBENT,
    IntervalForecaster,
)

MIN_POINTS_FOR_WEIGHTING = 5
MIN_RELATIVE_IMPROVEMENT = 0.20   # a challenger must beat the incumbent by this share on her own history ...
MAX_SIGN_TEST_P = 0.10            # ... and the difference must not be explainable by chance (six challengers are tried)
MIN_DECISIVE_CYCLES = 4
WEIGHT_FLOOR_DAYS = 0.5


@dataclass(frozen=True)
class Contribution:
    model_id: str
    version: str
    weight: float
    forecast_days: float | None
    backtest_mae_days: float | None
    backtest_points: int


@dataclass(frozen=True)
class FusedForecast:
    value_days: float
    contributions: tuple[Contribution, ...]
    used_fallback: bool


def _points_at(points: Sequence[BacktestPoint], indices: set[int]) -> list[BacktestPoint]:
    return [point for point in points if point.index in indices]


def _sign_test_p_value(challenger: Sequence[BacktestPoint], incumbent: Sequence[BacktestPoint]) -> float:
    """One-sided sign test: how likely is a record this good if the challenger were no better than the incumbent?

    Counted on the decisive test cycles only (ties decide nothing). A small p-value means the challenger was closer
    on far more cycles than chance explains. Fewer than the minimum decisive cycles gives 1.0 (no evidence).
    """

    by_index = {point.index: point for point in incumbent}
    wins = losses = 0
    for point in challenger:
        other = by_index.get(point.index)
        if other is None:
            continue
        if point.absolute_error < other.absolute_error - 1e-12:
            wins += 1
        elif point.absolute_error > other.absolute_error + 1e-12:
            losses += 1
    decisive = wins + losses
    if decisive < MIN_DECISIVE_CYCLES:
        return 1.0
    tail = sum(comb(decisive, k) for k in range(wins, decisive + 1))
    return tail / 2**decisive


def fused_forecast(intervals: Sequence[int]) -> FusedForecast | None:
    """The fused next-interval forecast, or None when there are too few intervals (fewer than three).

    The incumbent is her plain recent median. A challenger (recency-weighted, drift-aware, alternating) earns
    weight only by beating the incumbent on her own earlier cycles, with at least four test points; the
    incumbent keeps weight alongside them. If the incumbent itself loses to the naive baselines on her history,
    the best simple baseline is used instead and that is stated.
    """

    if len(intervals) < MIN_TRAIN_INTERVALS:
        return None

    incumbent_now = INCUMBENT.forecast(intervals)
    assert incumbent_now is not None  # three intervals are always enough for the median baseline
    incumbent_points = rolling_origin(INCUMBENT, intervals)
    incumbent_mae = mean_absolute_error(incumbent_points)

    members: list[tuple[IntervalForecaster, float, int, float | None]] = [
        (INCUMBENT, incumbent_now, len(incumbent_points), incumbent_mae)
    ]
    for challenger in CHALLENGER_FORECASTERS:
        current = challenger.forecast(intervals)
        if current is None:
            continue
        points = rolling_origin(challenger, intervals)
        if len(points) < MIN_POINTS_FOR_WEIGHTING:
            continue
        same_incumbent = mean_absolute_error(_points_at(incumbent_points, {point.index for point in points}))
        challenger_mae = mean_absolute_error(points)
        if (
            same_incumbent is not None
            and challenger_mae is not None
            and challenger_mae < same_incumbent * (1.0 - MIN_RELATIVE_IMPROVEMENT) - 1e-12
            and _sign_test_p_value(points, incumbent_points) <= MAX_SIGN_TEST_P
        ):
            members.append((challenger, current, len(points), challenger_mae))

    raw = [1.0 / (max(mae if mae is not None else 1.0, WEIGHT_FLOOR_DAYS) ** 2) for _, _, _, mae in members]
    total = sum(raw)
    weights = [value / total for value in raw]
    challengers = [forecaster for forecaster, _, _, _ in members[1:]]
    return FusedForecast(
        value_days=sum(weight * current for weight, (_, current, _, _) in zip(weights, members, strict=True)),
        contributions=tuple(
            Contribution(
                model_id=forecaster.model_id, version=forecaster.version, weight=weight,
                forecast_days=current, backtest_mae_days=mae, backtest_points=count,
            )
            for weight, (forecaster, current, count, mae) in zip(weights, members, strict=True)
        ),
        # True when the only challengers that earned weight are the naive baselines: nothing more elaborate helped.
        used_fallback=bool(challengers) and all(item.model_id.startswith("naive_") for item in challengers),
    )


def fused_rolling(intervals: Sequence[int]) -> list[BacktestPoint]:
    """The fused method replayed on her earlier cycles, each forecast made from only the intervals before it."""

    points: list[BacktestPoint] = []
    for index in range(MIN_TRAIN_INTERVALS, len(intervals)):
        forecast = fused_forecast(intervals[:index])
        if forecast is not None:
            points.append(BacktestPoint(index=index, forecast=forecast.value_days, actual=int(intervals[index])))
    return points
