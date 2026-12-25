from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from statistics import median

from app.reproductive.contracts.inputs import (
    ReproductiveIntelligenceInput,
)
from app.reproductive.contracts.outputs import CycleAnalysis

MINIMUM_OBSERVED_INTERVALS = 3
MAXIMUM_INTERVALS_FOR_ESTIMATION = 6
HIGH_VARIABILITY_RANGE_DAYS = 7


@dataclass(frozen=True)
class PredictionEligibility:
    eligible: bool
    selected_cycle_ids: tuple[str, ...]
    selected_intervals_days: tuple[int, ...]
    median_interval_days: float | None
    interval_range_days: int | None
    high_variability: bool
    limitations: tuple[str, ...]


def evaluate_prediction_eligibility(
    payload: ReproductiveIntelligenceInput,
    assessment: CycleAnalysis,
) -> PredictionEligibility:
    """Evaluate whether assessed evidence supports calendar estimates."""

    accepted_ids = set(assessment.accepted_cycle_record_ids)

    accepted_cycles = sorted(
        (
            record
            for record in payload.cycle_history
            if record.id in accepted_ids
        ),
        key=lambda record: (record.period_start, record.id),
    )

    intervals = assessment.observed_start_intervals_days
    selected_intervals = tuple(
        intervals[-MAXIMUM_INTERVALS_FOR_ESTIMATION:]
    )

    selected_cycles = accepted_cycles[
        -len(selected_intervals) - 1:
    ] if selected_intervals else []

    limitations: list[str] = []

    if len(selected_intervals) < MINIMUM_OBSERVED_INTERVALS:
        limitations.append(
            "At least four accepted period start dates, producing "
            "three observed intervals, are required for calendar "
            "prediction estimates."
        )

        return PredictionEligibility(
            eligible=False,
            selected_cycle_ids=tuple(
                record.id for record in selected_cycles
            ),
            selected_intervals_days=selected_intervals,
            median_interval_days=(
                float(median(selected_intervals))
                if selected_intervals
                else None
            ),
            interval_range_days=(
                max(selected_intervals) - min(selected_intervals)
                if selected_intervals
                else None
            ),
            high_variability=False,
            limitations=tuple(limitations),
        )

    interval_range = max(selected_intervals) - min(selected_intervals)
    high_variability = (
        interval_range > HIGH_VARIABILITY_RANGE_DAYS
    )

    if high_variability:
        limitations.append(
            "Observed cycle intervals vary substantially. "
            "A next-period estimate may be uncertain; calendar-based "
            "ovulation and fertile-window estimates are withheld."
        )

    if assessment.unverified_cycle_record_ids:
        limitations.append(
            "Some accepted cycle records are unverified. "
            "Predictions should be interpreted cautiously."
        )

    return PredictionEligibility(
        eligible=True,
        selected_cycle_ids=tuple(
            record.id for record in selected_cycles
        ),
        selected_intervals_days=selected_intervals,
        median_interval_days=float(median(selected_intervals)),
        interval_range_days=interval_range,
        high_variability=high_variability,
        limitations=tuple(limitations),
    )


def calculate_next_period_date(
    latest_period_start: date,
    median_interval_days: float,
) -> date:
    """Calculate a calendar estimate from the latest accepted start."""

    return latest_period_start + timedelta(
        days=round(median_interval_days)
    )
