"""Ovulation evidence from a woman's own observations: basal temperature and LH tests (M7.2 REP-040).

Every threshold, offset and spread is a parameter supplied by an approved registry rule (`FertilityParameters`);
nothing here knows what a "typical" luteal phase or temperature rise is. The code is only the arithmetic that
applies the rule to her records, and it says exactly which records it used.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from statistics import fmean, median

from app.reproductive.contracts.inputs import (
    FertilityParameters,
    ObservationType,
    ObservationValueCode,
    ReproductiveObservationRecord,
    TemperatureUnit,
)

# Sensor and data-entry sanity, not physiology: a reading outside this is a typing or device error and is ignored.
IMPLAUSIBLE_BELOW_CELSIUS = 33.0
IMPLAUSIBLE_ABOVE_CELSIUS = 40.5


@dataclass(frozen=True)
class DailyReading:
    day: date
    celsius: float
    observation_ids: tuple[str, ...]


@dataclass(frozen=True)
class OvulationEvidence:
    """One method's estimate of the ovulation date, with the spread the rule states for it."""

    method: str                     # fertility_bbt_shift | fertility_lh_surge | fertility_calendar
    estimate: date
    spread_days: int
    evidence_ids: tuple[str, ...]
    #: An explicit band when the method's spread is not symmetric (the calendar method).
    lower: date | None = None
    upper: date | None = None

    @property
    def band(self) -> tuple[date, date]:
        if self.lower is not None and self.upper is not None:
            return self.lower, self.upper
        return self.estimate - timedelta(days=self.spread_days), self.estimate + timedelta(days=self.spread_days)


def to_celsius(value: float, unit: TemperatureUnit) -> float:
    return value if unit is TemperatureUnit.CELSIUS else (value - 32.0) * 5.0 / 9.0


def daily_temperatures(
    observations: list[ReproductiveObservationRecord],
    accepted_ids: set[str],
    first: date,
    last: date,
) -> list[DailyReading]:
    """One reading per day (the median when there are several), from accepted temperature observations only.

    Readings without a unit are ignored rather than guessed; so are implausible values.
    """

    by_day: dict[date, list[tuple[float, str]]] = {}
    for record in observations:
        if (
            record.id not in accepted_ids
            or record.type is not ObservationType.BASAL_BODY_TEMPERATURE
            or record.numeric_value is None
            or record.temperature_unit is None
            or not first <= record.observed_on <= last
        ):
            continue
        celsius = to_celsius(float(record.numeric_value), record.temperature_unit)
        if not IMPLAUSIBLE_BELOW_CELSIUS <= celsius <= IMPLAUSIBLE_ABOVE_CELSIUS:
            continue
        by_day.setdefault(record.observed_on, []).append((celsius, record.id))
    return [
        DailyReading(day=day, celsius=float(median(value for value, _ in values)), observation_ids=tuple(sorted(i for _, i in values)))
        for day, values in sorted(by_day.items())
    ]


def detect_bbt_shift(readings: list[DailyReading], parameters: FertilityParameters) -> OvulationEvidence | None:
    """The first run of `bbt_sustained_days` consecutive daily readings that all sit at least `bbt_min_rise_celsius`
    above the mean of the `bbt_baseline_days` readings before them. Ovulation is estimated `bbt_ovulation_offset_days`
    before the first elevated day. Needs the rule's minimum number of readings in the cycle and consecutive days for
    the sustained run (a missing day breaks it), so a thin or gappy record yields nothing rather than a guess."""

    if len(readings) < parameters.bbt_min_readings_per_cycle:
        return None
    needed = parameters.bbt_baseline_days
    run = parameters.bbt_sustained_days

    for index in range(needed, len(readings) - run + 1):
        baseline = readings[index - needed:index]
        reference = fmean(item.celsius for item in baseline)
        candidate = readings[index:index + run]
        consecutive = all((candidate[step].day - candidate[0].day).days == step for step in range(run))
        if consecutive and all(item.celsius - reference >= parameters.bbt_min_rise_celsius - 1e-9 for item in candidate):
            ids = tuple(dict.fromkeys(i for item in [*baseline, *candidate] for i in item.observation_ids))
            return OvulationEvidence(
                method="fertility_bbt_shift",
                estimate=candidate[0].day - timedelta(days=parameters.bbt_ovulation_offset_days),
                spread_days=parameters.bbt_offset_spread_days,
                evidence_ids=ids,
            )
    return None


def first_lh_surge(
    observations: list[ReproductiveObservationRecord],
    accepted_ids: set[str],
    first: date,
    last: date,
    parameters: FertilityParameters,
) -> tuple[OvulationEvidence | None, int]:
    """The earliest positive ovulation test in the cycle; ovulation is `lh_ovulation_offset_days` after it. Also
    returns how many positive tests the cycle holds."""

    positives = sorted(
        (record for record in observations
         if record.id in accepted_ids
         and record.type is ObservationType.OVULATION_TEST
         and record.value_code is ObservationValueCode.POSITIVE
         and first <= record.observed_on <= last),
        key=lambda record: (record.observed_on, record.id),
    )
    if not positives:
        return None, 0
    earliest = positives[0]
    return (
        OvulationEvidence(
            method="fertility_lh_surge",
            estimate=earliest.observed_on + timedelta(days=parameters.lh_ovulation_offset_days),
            spread_days=parameters.lh_offset_spread_days,
            evidence_ids=(earliest.id,),
        ),
        len(positives),
    )
