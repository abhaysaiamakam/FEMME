"""Seeded synthetic cohorts with known ground truth (M7.2 plan §5).

These are *simulated* women. They test whether the engine behaves sensibly and honestly on the shapes of
history it will meet; they say nothing about how real women's cycles behave, and results are never reported as
clinical validation. Everything is driven by `random.Random(seed)`, so every run is identical.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from random import Random

BASE_DATE = date(2025, 1, 1)
TRUE_CYCLES = 30

LengthGenerator = Callable[[Random, int], float]


def _clip(value: float, low: int = 18, high: int = 90) -> int:
    return max(low, min(high, round(value)))


def _normal(mean: float, sd: float) -> LengthGenerator:
    return lambda rng, _index: rng.gauss(mean, sd)


def _drifting(start: float, per_cycle: float, limit: float, sd: float) -> LengthGenerator:
    def generate(rng: Random, index: int) -> float:
        moved = start + per_cycle * index
        moved = min(moved, start + limit) if per_cycle > 0 else max(moved, start - limit)
        return rng.gauss(moved, sd)
    return generate


def _with_outliers(mean: float, sd: float, probability: float, low: int, high: int) -> LengthGenerator:
    def generate(rng: Random, _index: int) -> float:
        value = rng.gauss(mean, sd)
        if rng.random() < probability:
            value += rng.randint(low, high)
        return value
    return generate


def _widening(mean: float, start_sd: float, end_sd: float) -> LengthGenerator:
    def generate(rng: Random, index: int) -> float:
        sd = start_sd + (end_sd - start_sd) * min(index / TRUE_CYCLES, 1.0)
        return rng.gauss(mean + index * 0.25, sd)
    return generate


def _alternating(first: int, second: int, jitter: float) -> LengthGenerator:
    return lambda rng, index: rng.gauss(first if index % 2 == 0 else second, jitter)


def _mixture(first: int, second: int, jitter: float) -> LengthGenerator:
    return lambda rng, _index: rng.gauss(first if rng.random() < 0.5 else second, jitter)


@dataclass(frozen=True)
class Archetype:
    name: str
    description: str
    lengths: LengthGenerator
    miss_probability: float = 0.0        # a period that happened is never logged
    duplicate_probability: float = 0.0   # the same period logged twice on neighbouring days
    entry_error_probability: float = 0.0 # a logged start date is off by a few days
    #: Whether a good engine is expected to be accurate here, or only honest (wide, or abstaining).
    predictable: bool = True


ARCHETYPES: tuple[Archetype, ...] = (
    Archetype("regular_28", "steady cycles around 28 days", _normal(28, 1.5)),
    Archetype("regular_long", "steady long cycles around 33 days", _normal(33, 2.0)),
    Archetype("regular_short", "steady short cycles around 25 days", _normal(25, 1.5)),
    Archetype("moderate_variability", "cycles around 29 days with sd 4", _normal(29, 4.0)),
    Archetype("lengthening", "cycles lengthening by 0.6 day per cycle up to +8 days", _drifting(27, 0.6, 8, 1.5)),
    Archetype("shortening", "cycles shortening by 0.5 day per cycle up to -6 days", _drifting(32, -0.5, 6, 1.5)),
    Archetype("occasional_delays", "regular with 8 per cent of cycles delayed by 10 to 20 days", _with_outliers(28, 1.5, 0.08, 10, 20)),
    Archetype("missed_logs", "regular, 10 per cent of periods never logged", _normal(28, 1.5), miss_probability=0.10),
    Archetype("duplicates", "regular, 8 per cent of periods logged twice", _normal(28, 1.5), duplicate_probability=0.08),
    Archetype("entry_errors", "regular, 10 per cent of start dates mis-entered by up to 4 days", _normal(28, 1.5), entry_error_probability=0.10),
    Archetype("widening", "increasingly variable and lengthening (a transition-like shape)", _widening(30, 2.0, 9.0), predictable=False),
    Archetype("alternating", "alternating 26 and 38 day cycles", _alternating(26, 38, 1.5)),
    Archetype("irregular_wide", "very irregular: a 50-50 mixture of 24 and 52 day cycles", _mixture(24, 52, 4.0), predictable=False),
)


@dataclass(frozen=True)
class SimulatedWoman:
    archetype: Archetype
    true_starts: tuple[date, ...]
    logged_starts: tuple[tuple[int, date], ...]   # (true cycle index, logged date); missed ones are absent

    def history(self, last_true_index: int, today: date) -> list[dict[str, str]]:
        """Records she has logged by `today` for true cycles 0..last_true_index, as the engine's input shape.

        A period still in progress has no end date yet (and an end date in the future would be refused as a
        future-dated record), exactly as the product records it.
        """

        records: list[dict[str, str]] = []
        for number, (index, start) in enumerate(self.logged_starts):
            if index > last_true_index:
                continue
            # Nobody can log a start date in the future: a mis-entered date is at worst today.
            start = min(start, today)
            end = start + timedelta(days=4)
            record = {
                "id": f"c{number}",
                "period_start": start.isoformat(),
                "source": "USER_ENTERED",
                "verification": "USER_CONFIRMED",
            }
            if end <= today:
                record["period_end"] = end.isoformat()
            records.append(record)
        return records


def simulate_woman(archetype: Archetype, seed: int) -> SimulatedWoman:
    rng = Random(seed)
    starts = [BASE_DATE + timedelta(days=rng.randint(0, 27))]
    for index in range(TRUE_CYCLES):
        starts.append(starts[-1] + timedelta(days=_clip(archetype.lengths(rng, index))))

    logged: list[tuple[int, date]] = []
    for index, start in enumerate(starts):
        if archetype.miss_probability and rng.random() < archetype.miss_probability:
            continue
        shown = start
        if archetype.entry_error_probability and rng.random() < archetype.entry_error_probability:
            shown = start + timedelta(days=rng.choice([-4, -3, -2, 2, 3, 4]))
        logged.append((index, shown))
        if archetype.duplicate_probability and rng.random() < archetype.duplicate_probability:
            logged.append((index, shown + timedelta(days=rng.choice([1, 2]))))

    return SimulatedWoman(archetype=archetype, true_starts=tuple(starts), logged_starts=tuple(logged))
