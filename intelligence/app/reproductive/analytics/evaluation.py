"""Seeded synthetic cohorts for the cycle analytics (M7.3 plan section 5).

Simulated women with a known truth: whether their cycle lengths drift, whether a pattern was planted. They test that
the analytics behave sensibly and honestly; they say nothing about how real women's cycles behave and are never
reported as clinical validation. Everything is driven by `random.Random(seed)`.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from random import Random

from app.reproductive.analytics.contracts import (
    CycleAnalyticsInput,
    PatternKind,
    PatternStatus,
    TrendDirection,
    TrendSeries,
)
from app.reproductive.analytics.engine import analyse_cycles, detect_patterns

START = date(2025, 1, 1)


def build_input(
    intervals: list[int],
    *,
    spotting_cycle_days: list[int | None] | None = None,
    period_days: int = 5,
    seed_offset: int = 0,
) -> CycleAnalyticsInput:
    """Cycle records whose start-to-start intervals are exactly `intervals`; optional spotting per cycle."""

    records: list[dict] = []
    observations: list[dict] = []
    current = START + timedelta(days=seed_offset)
    for index in range(len(intervals) + 1):
        records.append({
            "id": f"c{index:03d}", "period_start": current.isoformat(),
            "period_end": (current + timedelta(days=period_days - 1)).isoformat(),
            "source": "USER_ENTERED", "verification": "USER_CONFIRMED",
        })
        if spotting_cycle_days and index < len(spotting_cycle_days) and spotting_cycle_days[index] is not None:
            day = current + timedelta(days=int(spotting_cycle_days[index]) - 1)
            observations.append({
                "id": f"s{index:03d}", "type": "SPOTTING", "observed_on": day.isoformat(), "value_code": "PRESENT",
                "source": "USER_ENTERED", "verification": "USER_CONFIRMED",
            })
        if index < len(intervals):
            current += timedelta(days=intervals[index])
    last = date.fromisoformat(records[-1]["period_start"])
    return CycleAnalyticsInput.model_validate({
        "analysis_date": (last + timedelta(days=30)).isoformat(),
        "cycle_history": records, "observations": observations,
    })


def drifting_intervals(rng: Random, count: int, base: float, slope: float, sd: float) -> list[int]:
    return [max(18, round(rng.gauss(base + slope * index, sd))) for index in range(count)]


@dataclass(frozen=True)
class TrendCell:
    slope: float
    cycles: int
    cases: int
    clear_rate: float
    correct_direction_rate: float


def evaluate_trend(slope: float, cycles: int, cases: int, seed: int, *, base: float = 28.0, sd: float = 1.5) -> TrendCell:
    rng = Random(seed)
    clear = correct = 0
    for _ in range(cases):
        result = analyse_cycles(build_input(drifting_intervals(rng, cycles, base, slope, sd))).trends[0]
        if result.direction in (TrendDirection.LENGTHENING, TrendDirection.SHORTENING):
            clear += 1
            if (result.direction is TrendDirection.LENGTHENING) == (slope > 0):
                correct += 1
    return TrendCell(slope, cycles, cases, clear / cases, correct / cases)


@dataclass(frozen=True)
class PatternCell:
    kind: str
    planted: bool
    cases: int
    detection_rate: float


def _plant_cycles(rng: Random, kind: PatternKind, base: float, sd: float, shift: int, count: int = 12, occurrences: int = 3) -> list[int]:
    values = [max(18, round(rng.gauss(base, sd))) for _ in range(count)]
    window_start = count - 8
    for position in rng.sample(range(window_start, count), occurrences):
        values[position] = values[position] + (-shift if kind is PatternKind.RECURRING_SHORT_CYCLES else shift)
    return values


def evaluate_cycle_pattern(kind: PatternKind, planted: bool, cases: int, seed: int, *, shift: int = 10, base: float = 29.0, sd: float = 1.5) -> PatternCell:
    rng = Random(seed)
    found = 0
    for _ in range(cases):
        intervals = _plant_cycles(rng, kind, base, sd, shift) if planted else [max(18, round(rng.gauss(base, sd))) for _ in range(12)]
        results = {item.kind: item for item in detect_patterns(build_input(intervals)).results}
        found += results[kind].status is PatternStatus.PRESENT
    return PatternCell(kind.value, planted, cases, found / cases)


def evaluate_spotting(planted: bool, cases: int, seed: int, *, base_day: int = 13, jitter: int = 1, cycles: int = 8, recurring_cycles: int = 4) -> PatternCell:
    rng = Random(seed)
    found = 0
    for _ in range(cases):
        intervals = [max(24, round(rng.gauss(29, 1.5))) for _ in range(cycles)]
        days: list[int | None] = [None] * (cycles + 1)
        if planted:
            for position in rng.sample(range(cycles + 1), recurring_cycles):
                days[position] = base_day + rng.randint(-jitter, jitter)
        else:
            for position in range(cycles + 1):
                if rng.random() < 0.25:
                    days[position] = rng.randint(8, 24)
        results = {item.kind: item for item in detect_patterns(build_input(intervals, spotting_cycle_days=days)).results}
        found += results[PatternKind.RECURRING_SPOTTING_TIMING].status is PatternStatus.PRESENT
    return PatternCell("RECURRING_SPOTTING_TIMING", planted, cases, found / cases)


__all__ = [
    "START",
    "PatternCell",
    "TrendCell",
    "TrendSeries",
    "build_input",
    "drifting_intervals",
    "evaluate_cycle_pattern",
    "evaluate_spotting",
    "evaluate_trend",
]
