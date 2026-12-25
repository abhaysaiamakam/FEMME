"""Seeded simulated women with known ovulation dates, temperature charts and ovulation tests (M7.2, REP-040).

The simulation's own assumptions (how long a luteal phase is, how large a temperature rise is) are *test inputs
chosen by us*, written in this file so the evaluation is reproducible. They are not clinical statements, are not
used by the engine, and the engine receives its numbers only from a rule's parameters. A run where the rule's
numbers differ from the simulation's measures how sensitive the estimates are to that rule.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from random import Random

from app.reproductive.contracts.inputs import FertilityParameters

BASE_DATE = date(2025, 1, 1)
CYCLES = 9

#: Synthetic rule parameters that match the simulation (a "well-reviewed" rule). Test data, not guidance.
MATCHED_PARAMETERS = FertilityParameters(
    luteal_phase_days=14,
    luteal_phase_spread_days=2,
    fertile_days_before_ovulation=5,
    fertile_days_after_ovulation=1,
    bbt_baseline_days=6,
    bbt_min_rise_celsius=0.2,
    bbt_sustained_days=3,
    bbt_ovulation_offset_days=1,
    bbt_offset_spread_days=1,
    bbt_min_readings_per_cycle=10,
    lh_ovulation_offset_days=1,
    lh_offset_spread_days=1,
    max_interval_range_days_for_calendar=7,
)


@dataclass(frozen=True)
class FertilityArchetype:
    name: str
    description: str
    cycle_mean: float
    cycle_sd: float
    luteal_mean: float = 14.0
    luteal_sd: float = 1.0
    bbt_log_probability: float = 0.0          # chance she records a temperature on a given day
    bbt_noise_celsius: float = 0.08
    bbt_rise_celsius: float = 0.35
    lh_test_probability: float = 0.0          # chance she tests on a given day of the testing window
    lh_sensitivity: float = 0.9
    feverish_day_probability: float = 0.0     # a spurious high reading on a pre-ovulation day


ARCHETYPES: tuple[FertilityArchetype, ...] = (
    FertilityArchetype("calendar_only_regular", "regular cycles, no temperature or tests", 28, 1.2),
    FertilityArchetype("calendar_only_irregular", "irregular cycles, no temperature or tests", 31, 6.0),
    FertilityArchetype("temperature_daily", "regular cycles, a temperature almost every day", 28, 1.2, bbt_log_probability=0.95),
    FertilityArchetype("temperature_gappy", "regular cycles, a temperature on 6 days in 10", 28, 1.2, bbt_log_probability=0.6),
    FertilityArchetype("temperature_noisy", "daily temperature, large noise and occasional fevers", 28, 1.2, bbt_log_probability=0.9, bbt_noise_celsius=0.14, feverish_day_probability=0.04),
    FertilityArchetype("tests_only", "ovulation tests in the window, no temperature", 28, 1.2, lh_test_probability=0.8),
    FertilityArchetype("temperature_and_tests", "daily temperature and ovulation tests", 28, 1.2, bbt_log_probability=0.9, lh_test_probability=0.8),
    FertilityArchetype("irregular_with_tests", "irregular cycles, ovulation tests every day of the window", 31, 6.0, lh_test_probability=0.95),
)


@dataclass(frozen=True)
class SimulatedFertileWoman:
    archetype: FertilityArchetype
    starts: tuple[date, ...]
    ovulations: tuple[date, ...]            # the true ovulation date of each cycle
    temperatures: tuple[tuple[date, float], ...]
    tests: tuple[tuple[date, bool], ...]    # (day, positive)


def simulate_fertile_woman(archetype: FertilityArchetype, seed: int, cycles: int = CYCLES) -> SimulatedFertileWoman:
    rng = Random(seed)
    start = BASE_DATE + timedelta(days=rng.randint(0, 27))
    starts: list[date] = []
    ovulations: list[date] = []
    temperatures: list[tuple[date, float]] = []
    tests: list[tuple[date, bool]] = []
    for _ in range(cycles):
        length = max(21, round(rng.gauss(archetype.cycle_mean, archetype.cycle_sd)))
        luteal = max(8, min(18, round(rng.gauss(archetype.luteal_mean, archetype.luteal_sd))))
        ovulation_day = max(6, length - luteal)
        ovulation = start + timedelta(days=ovulation_day)
        for offset in range(length):
            day = start + timedelta(days=offset)
            if archetype.bbt_log_probability and rng.random() < archetype.bbt_log_probability:
                reading = 36.4 + rng.gauss(0.0, archetype.bbt_noise_celsius)
                if offset > ovulation_day:
                    reading += archetype.bbt_rise_celsius
                elif archetype.feverish_day_probability and rng.random() < archetype.feverish_day_probability:
                    reading += 0.5
                temperatures.append((day, round(reading, 2)))
            if archetype.lh_test_probability and ovulation_day - 6 <= offset <= ovulation_day + 1 and rng.random() < archetype.lh_test_probability:
                surge = offset in (ovulation_day - 1,) and rng.random() < archetype.lh_sensitivity
                tests.append((day, surge))
        starts.append(start)
        ovulations.append(ovulation)
        start += timedelta(days=length)
    return SimulatedFertileWoman(archetype, tuple(starts), tuple(ovulations), tuple(temperatures), tuple(tests))
