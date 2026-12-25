"""Contracts of the descriptive cycle analytics (M7.3 stage A, REP-003, REP-004, REP-007, REP-008, REP-035, REP-036).

Everything here is a number, a code or a record identifier: no sentence, no judgement, no condition name. Reviewed
wording belongs to a later milestone (DD-047). Input is the reproductive request without fertility parameters, plus
an optional variability rule.
"""

from __future__ import annotations

from datetime import date
from enum import StrEnum
from typing import Any

from pydantic import Field, field_validator

from app.reproductive.contracts.inputs import (
    ContractModel,
    CycleHistoryRecord,
    RecordSource,
    ReproductiveContext,
    ReproductiveObservationRecord,
    VerificationStatus,
    validate_calendar_date,
)
from app.reproductive.contracts.outputs import ExclusionReason

ANALYTICS_ENGINE_VERSION = "reproductive-analytics-engine-1.0.0"


class VariabilityRuleParameters(ContractModel):
    """The threshold of the variability flag, supplied by an approved registry rule (REP-043, REP-044).

    There is no default: what counts as a high variability is clinical content owned by a reviewed rule. The ranges
    only keep a malformed rule from producing nonsense.
    """

    window_cycles: int = Field(ge=3, le=24)
    max_range_days: float = Field(ge=1, le=120)


class CycleAnalyticsInput(ContractModel):
    schema_version: str = Field(default="1.0", pattern=r"^1\.0$")
    analysis_date: date
    cycle_history: list[CycleHistoryRecord] = Field(default_factory=list, max_length=500)
    observations: list[ReproductiveObservationRecord] = Field(default_factory=list, max_length=5000)
    context: ReproductiveContext = Field(default_factory=ReproductiveContext)
    variability_rule: VariabilityRuleParameters | None = None

    @field_validator("analysis_date", mode="before")
    @classmethod
    def validate_analysis_date(cls, value: Any) -> date:
        return validate_calendar_date(value)


class AnalyticsStatus(StrEnum):
    GENERATED = "GENERATED"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"


class CycleState(StrEnum):
    INCLUDED = "INCLUDED"
    EXCLUDED = "EXCLUDED"
    MERGED_AS_SAME_PERIOD = "MERGED_AS_SAME_PERIOD"


class LimitationCode(StrEnum):
    NO_USABLE_HISTORY = "NO_USABLE_HISTORY"
    TOO_FEW_INTERVALS_FOR_VARIABILITY = "TOO_FEW_INTERVALS_FOR_VARIABILITY"
    TOO_FEW_INTERVALS_FOR_TREND = "TOO_FEW_INTERVALS_FOR_TREND"
    TOO_FEW_PERIOD_LENGTHS_FOR_TREND = "TOO_FEW_PERIOD_LENGTHS_FOR_TREND"
    PERIOD_END_MISSING = "PERIOD_END_MISSING"
    PROBABLE_UNLOGGED_PERIOD_SET_ASIDE = "PROBABLE_UNLOGGED_PERIOD_SET_ASIDE"
    OVERLAPPING_RECORDS_CONSOLIDATED = "OVERLAPPING_RECORDS_CONSOLIDATED"
    UNVERIFIED_RECORDS_INCLUDED = "UNVERIFIED_RECORDS_INCLUDED"


class HistoryRow(ContractModel):
    record_id: str
    period_start: date
    period_end: date | None
    #: Inclusive count of days from start to end; absent when no end is recorded. Never user-entered.
    period_length_days: int | None
    state: CycleState
    exclusion_reason: ExclusionReason | None
    #: Start to start, to the next included cycle. Never user-entered (REP-003).
    interval_to_next_days: int | None
    #: The interval looks like it contains a period that was never logged; it is left out of the statistics.
    interval_set_aside: bool
    recovered_from_overlap: bool
    linked_observation_count: int
    source: RecordSource
    verification: VerificationStatus


class VariabilityWindow(ContractModel):
    label: str
    interval_count: int
    median_days: float | None
    mean_days: float | None
    minimum_days: int | None
    maximum_days: int | None
    range_days: int | None
    mad_days: float | None
    standard_deviation_days: float | None
    coefficient_of_variation: float | None


class FlagStatus(StrEnum):
    FLAG_INACTIVE = "FLAG_INACTIVE"
    EVALUATED = "EVALUATED"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"


class VariabilityFlag(ContractModel):
    status: FlagStatus
    exceeds_threshold: bool | None = None
    window_cycles: int | None = None
    max_range_days: float | None = None
    observed_range_days: int | None = None


class TrendSeries(StrEnum):
    CYCLE_LENGTH = "CYCLE_LENGTH"
    PERIOD_LENGTH = "PERIOD_LENGTH"


class TrendDirection(StrEnum):
    LENGTHENING = "LENGTHENING"
    SHORTENING = "SHORTENING"
    NO_CLEAR_TREND = "NO_CLEAR_TREND"


class Trend(ContractModel):
    series: TrendSeries
    status: AnalyticsStatus
    direction: TrendDirection | None
    sample_size: int
    slope_days_per_cycle: float | None
    change_over_window_days: float | None
    earlier_median_days: float | None
    later_median_days: float | None
    p_value: float | None
    alpha: float
    method: str


class AnalyticsDataQuality(ContractModel):
    accepted_cycle_count: int
    interval_count: int
    used_interval_count: int
    set_aside_interval_count: int
    excluded_record_count: int
    merged_record_count: int
    unverified_share: float | None
    span_days: int | None
    period_length_recorded_count: int


class CycleAnalyticsOutput(ContractModel):
    schema_version: str = "1.0"
    status: AnalyticsStatus
    analyzed_on: date
    algorithm_version: str
    request_sha256: str | None = None
    history: list[HistoryRow]
    variability: list[VariabilityWindow]
    variability_flag: VariabilityFlag
    trends: list[Trend]
    data_quality: AnalyticsDataQuality
    limitations: list[LimitationCode]


class PatternKind(StrEnum):
    RECURRING_SHORT_CYCLES = "RECURRING_SHORT_CYCLES"
    RECURRING_LONG_CYCLES = "RECURRING_LONG_CYCLES"
    RECURRING_SPOTTING_TIMING = "RECURRING_SPOTTING_TIMING"


class PatternStatus(StrEnum):
    PRESENT = "PRESENT"
    NOT_PRESENT = "NOT_PRESENT"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"


class PatternParameters(ContractModel):
    """The engineering choices behind pattern detection, stated in every output (never clinical thresholds)."""

    window_cycles: int
    min_occurrences: int
    band_mad_multiple: float
    band_floor_days: int
    min_intervals: int
    spotting_window_days: int
    spotting_min_cycles: int


class PatternResult(ContractModel):
    kind: PatternKind
    status: PatternStatus
    occurrences: int
    cycles_considered: int
    #: Personal band the cycle lengths were compared with (cycle-length patterns only).
    usual_range_low_days: float | None = None
    usual_range_high_days: float | None = None
    #: Cycle-day window where the events recurred (spotting timing only; day 1 is the first day of the period).
    cycle_day_from: int | None = None
    cycle_day_to: int | None = None
    evidence_record_ids: list[str] = Field(default_factory=list)
    evidence_observation_ids: list[str] = Field(default_factory=list)


class PatternTrace(ContractModel):
    """One record and the number it adds to (M11.4). Records with the same kind, count and unit add one between them."""

    kind: PatternKind
    record_type: str  # CYCLE or OBSERVATION
    record_id: str
    count: str
    unit: int


class PatternExclusion(ContractModel):
    record_id: str
    reason: str


class PatternsOutput(ContractModel):
    schema_version: str = "1.0"
    status: AnalyticsStatus
    analyzed_on: date
    algorithm_version: str
    request_sha256: str | None = None
    parameters: PatternParameters
    results: list[PatternResult]
    limitations: list[LimitationCode]
    #: What each number was made of (M11.4, D3). Added beside the results, which are as before.
    trace: list[PatternTrace] = Field(default_factory=list)
    excluded_records: list[PatternExclusion] = Field(default_factory=list)
