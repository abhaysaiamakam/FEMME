"""Features of a woman's own cycle history (M7.2, stage A).

Standard library only and deterministic: the same records give the same features on every machine.
Everything here is statistics on her own data; nothing encodes a clinical threshold. The few fixed
numbers are engineering choices, named below, and stated in the output when they matter.
"""

from __future__ import annotations

import itertools
from dataclasses import dataclass
from datetime import date
from statistics import median

from app.reproductive.contracts.inputs import (
    CycleHistoryRecord,
    ReproductiveIntelligenceInput,
    VerificationStatus,
)
from app.reproductive.contracts.outputs import CycleAnalysis, ExclusionReason

# Engineering choices (not clinical rules). Each is exercised by the tests and the evaluation harness.
MAX_INTERVALS_CONSIDERED = 24          # older history is ignored: cycles change over years
MISSED_LOG_MIN_INTERVALS = 4           # need a stable picture before calling an interval a missed log
MISSED_LOG_MAX_RELATIVE_MAD = 0.12     # only for women whose other intervals are tight
MISSED_LOG_LOW_RATIO = 1.75            # an interval this many times her typical length ...
MISSED_LOG_HIGH_RATIO = 2.35           # ... up to this many looks like a period that was never logged
DRIFT_MIN_INTERVALS = 6
DRIFT_WINDOW = 10
DRIFT_MIN_TOTAL_DAYS = 3.0             # cumulative change over the window that counts as drift ...
DRIFT_NOISE_FACTOR = 2.0               # ... and must exceed this many noise units (scaled MAD)
STALE_HISTORY_DAYS = 365
DUPLICATE_START_GAP_DAYS = 7           # overlapping records whose starts are this close are one period logged twice
MAD_SCALE = 1.4826                     # makes MAD comparable to a standard deviation for bell-shaped noise


@dataclass(frozen=True)
class IntervalPoint:
    """One observed start-to-start interval and the two records it connects."""

    days: int
    from_record_id: str
    to_record_id: str


@dataclass(frozen=True)
class CycleFeatures:
    accepted_cycles: tuple[CycleHistoryRecord, ...]
    all_intervals: tuple[IntervalPoint, ...]
    used_intervals: tuple[IntervalPoint, ...]
    set_aside_intervals: tuple[IntervalPoint, ...]
    latest_start: date | None
    days_since_latest_start: int | None
    median_days: float | None
    mad_days: float | None
    range_days: int | None
    drift_slope_days_per_cycle: float | None
    drift_detected: bool
    unverified_share: float | None
    recovered_record_ids: tuple[str, ...] = ()
    merged_record_ids: tuple[str, ...] = ()

    @property
    def used_days(self) -> list[int]:
        return [point.days for point in self.used_intervals]

    @property
    def evidence_record_ids(self) -> tuple[str, ...]:
        """Every record the estimate rests on: the ends of each used interval, and the latest start."""

        seen: dict[str, None] = {}
        for point in self.used_intervals:
            seen.setdefault(point.from_record_id)
            seen.setdefault(point.to_record_id)
        if self.accepted_cycles:
            seen.setdefault(self.accepted_cycles[-1].id)
        return tuple(seen)


def mad(values: list[float] | list[int]) -> float:
    """Median absolute deviation (raw)."""

    centre = median(values)
    return float(median(abs(value - centre) for value in values))


def theil_sen_slope(values: list[float] | list[int]) -> float:
    """Median of pairwise slopes: a trend that a single outlier cannot move much."""

    slopes = [
        (values[j] - values[i]) / (j - i)
        for i in range(len(values))
        for j in range(i + 1, len(values))
    ]
    return float(median(slopes)) if slopes else 0.0


def detect_set_aside(points: list[IntervalPoint]) -> list[IntervalPoint]:
    """Intervals that probably contain an unlogged period.

    Conservative on purpose: only when at least four intervals exist, the woman's other intervals are tight
    (relative MAD small), and an interval is close to double her typical length. Anything else is treated as
    real variability. The caller states the assumption in the output and never merges silently.
    """

    if len(points) < MISSED_LOG_MIN_INTERVALS:
        return []

    days = [point.days for point in points]
    typical = float(median(days))
    if typical <= 0:
        return []

    candidates = [
        point for point in points
        if MISSED_LOG_LOW_RATIO * typical <= point.days <= MISSED_LOG_HIGH_RATIO * typical
    ]
    if not candidates:
        return []

    kept = [point.days for point in points if point not in candidates]
    if len(kept) < 3:
        return []
    if mad(kept) / float(median(kept)) > MISSED_LOG_MAX_RELATIVE_MAD:
        return []
    return candidates


def consolidate_overlapping_duplicates(
    payload: ReproductiveIntelligenceInput,
    assessment: CycleAnalysis,
) -> list[str]:
    """Records the assessment dropped only because two logs of one period overlap; the earliest of each is kept.

    The assessment is deliberately conservative and drops both records of an overlapping pair. When their starts
    are within a few days that is almost certainly one period logged twice, and dropping both loses a real period.
    The earliest record is recovered (an assumption, stated in the output); records with any other problem are not.
    """

    recoverable = {ExclusionReason.OVERLAPPING_PERIOD, ExclusionReason.DUPLICATE_RECORD}
    reasons = {item.record_id: item.reason for item in assessment.excluded_records}
    occurrences: dict[str, int] = {}
    for record in payload.cycle_history:
        occurrences[record.id] = occurrences.get(record.id, 0) + 1

    candidates = sorted(
        (
            record for record in payload.cycle_history
            if reasons.get(record.id) in recoverable and occurrences[record.id] == 1
        ),
        key=lambda record: (record.period_start, record.id),
    )
    accepted = {record.id for record in payload.cycle_history if record.id in set(assessment.accepted_cycle_record_ids)}
    accepted_starts = [record.period_start for record in payload.cycle_history if record.id in accepted]

    recovered: list[str] = []
    cluster_start: date | None = None
    for record in candidates:
        if cluster_start is not None and (record.period_start - cluster_start).days <= DUPLICATE_START_GAP_DAYS:
            continue                                   # a later log of the same period
        cluster_start = record.period_start
        if any(abs((record.period_start - start).days) <= DUPLICATE_START_GAP_DAYS for start in accepted_starts):
            continue                                   # already represented by an accepted record
        recovered.append(record.id)
    return recovered


def extract_features(
    payload: ReproductiveIntelligenceInput,
    assessment: CycleAnalysis,
) -> CycleFeatures:
    recovered = consolidate_overlapping_duplicates(payload, assessment)
    accepted_ids = set(assessment.accepted_cycle_record_ids) | set(recovered)
    ordered = sorted(
        (record for record in payload.cycle_history if record.id in accepted_ids),
        key=lambda record: (record.period_start, record.id),
    )
    # A start within a few days of the previous one is the same period logged again, not a new cycle.
    kept: list[CycleHistoryRecord] = []
    merged: list[str] = []
    for record in ordered:
        if kept and (record.period_start - kept[-1].period_start).days <= DUPLICATE_START_GAP_DAYS:
            merged.append(record.id)
            continue
        kept.append(record)
    cycles = tuple(kept)

    all_points = [
        IntervalPoint(
            days=(later.period_start - earlier.period_start).days,
            from_record_id=earlier.id,
            to_record_id=later.id,
        )
        for earlier, later in itertools.pairwise(cycles)
    ]
    # Same-day starts are removed by the assessment; a non-positive interval would mean a bug upstream.
    all_points = [point for point in all_points if point.days > 0]
    considered = all_points[-MAX_INTERVALS_CONSIDERED:]

    set_aside = detect_set_aside(considered)
    used = [point for point in considered if point not in set_aside]

    latest = cycles[-1].period_start if cycles else None
    elapsed = (payload.analysis_date - latest).days if latest else None

    days = [point.days for point in used]
    centre = float(median(days)) if days else None
    spread = mad(days) if days else None
    value_range = (max(days) - min(days)) if days else None

    slope: float | None = None
    drifting = False
    if len(days) >= DRIFT_MIN_INTERVALS:
        window = days[-DRIFT_WINDOW:]
        slope = theil_sen_slope(window)
        noise = MAD_SCALE * mad(window)
        total = abs(slope) * (len(window) - 1)
        drifting = total >= max(DRIFT_MIN_TOTAL_DAYS, DRIFT_NOISE_FACTOR * noise)

    unverified = [
        record for record in cycles if record.verification == VerificationStatus.UNVERIFIED
    ]

    return CycleFeatures(
        accepted_cycles=cycles,
        all_intervals=tuple(considered),
        used_intervals=tuple(used),
        set_aside_intervals=tuple(set_aside),
        latest_start=latest,
        days_since_latest_start=elapsed,
        median_days=centre,
        mad_days=spread,
        range_days=value_range,
        drift_slope_days_per_cycle=slope,
        drift_detected=drifting,
        unverified_share=(len(unverified) / len(cycles)) if cycles else None,
        recovered_record_ids=tuple(recovered),
        merged_record_ids=tuple(merged),
    )
