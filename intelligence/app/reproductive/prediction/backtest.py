"""Rolling-origin backtest on her own history: how would this method have predicted her earlier cycles?

Each earlier interval is forecast from only the intervals before it, so no forecast ever sees its own answer.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from app.reproductive.prediction.forecasters import IntervalForecaster

MIN_TRAIN_INTERVALS = 3


@dataclass(frozen=True)
class BacktestPoint:
    index: int          # position of the interval being predicted
    forecast: float
    actual: int

    @property
    def residual(self) -> float:
        return self.actual - self.forecast

    @property
    def absolute_error(self) -> float:
        return abs(self.residual)


def rolling_origin(
    forecaster: IntervalForecaster,
    intervals: Sequence[int],
    min_train: int = MIN_TRAIN_INTERVALS,
) -> list[BacktestPoint]:
    points: list[BacktestPoint] = []
    for index in range(min_train, len(intervals)):
        forecast = forecaster.forecast(intervals[:index])
        if forecast is not None:
            points.append(BacktestPoint(index=index, forecast=forecast, actual=int(intervals[index])))
    return points


def mean_absolute_error(points: Sequence[BacktestPoint]) -> float | None:
    if not points:
        return None
    return sum(point.absolute_error for point in points) / len(points)
