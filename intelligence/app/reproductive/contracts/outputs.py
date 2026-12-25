
from __future__ import annotations

from datetime import date, datetime
from enum import StrEnum

from pydantic import Field, field_validator

from .inputs import ContractModel, validate_calendar_date


class AnalysisStatus(StrEnum):
    GENERATED = "GENERATED"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"
    NOT_APPLICABLE = "NOT_APPLICABLE"


class PredictionType(StrEnum):
    NEXT_PERIOD = "NEXT_PERIOD"
    OVULATION = "OVULATION"
    FERTILE_WINDOW_START = "FERTILE_WINDOW_START"
    FERTILE_WINDOW_END = "FERTILE_WINDOW_END"


class ExclusionReason(StrEnum):
    REJECTED_RECORD = "REJECTED_RECORD"
    INVALID_PERIOD_ORDER = "INVALID_PERIOD_ORDER"
    OVERLAPPING_PERIOD = "OVERLAPPING_PERIOD"
    FUTURE_DATED_RECORD = "FUTURE_DATED_RECORD"
    DUPLICATE_RECORD = "DUPLICATE_RECORD"


class ObservationAssociationStatus(StrEnum):
    CYCLE_NOT_INCLUDED = "CYCLE_NOT_INCLUDED"
    CYCLE_EXCLUDED = "CYCLE_EXCLUDED"


class ObservationAssociationFinding(ContractModel):
    observation_id: str
    cycle_record_id: str
    status: ObservationAssociationStatus


class ExcludedRecord(ContractModel):
    record_id: str
    reason: ExclusionReason


class CycleAnalysis(ContractModel):
    accepted_cycle_record_ids: list[str] = Field(default_factory=list)
    accepted_observation_ids: list[str] = Field(default_factory=list)

    unverified_cycle_record_ids: list[str] = Field(default_factory=list)
    unverified_observation_ids: list[str] = Field(default_factory=list)

    observed_start_intervals_days: list[int] = Field(default_factory=list)
    observed_interval_count: int = 0
    median_observed_interval_days: float | None = None
    minimum_observed_interval_days: int | None = None
    maximum_observed_interval_days: int | None = None

    observation_association_findings: list[
        ObservationAssociationFinding
    ] = Field(default_factory=list)

    excluded_records: list[ExcludedRecord] = Field(default_factory=list)
    observation_excluded_records: list[ExcludedRecord] = Field(
        default_factory=list
    )

    limitations: list[str] = Field(default_factory=list)


class AbstentionReason(StrEnum):
    """Why the engine withheld an estimate. Mapped by the backend to the findings vocabulary."""

    NO_USABLE_HISTORY = "NO_USABLE_HISTORY"
    INSUFFICIENT_INTERVALS = "INSUFFICIENT_INTERVALS"
    STALE_HISTORY = "STALE_HISTORY"
    SPREAD_TOO_WIDE = "SPREAD_TOO_WIDE"
    OVERDUE_BEYOND_HISTORY = "OVERDUE_BEYOND_HISTORY"
    PREGNANCY_ONGOING = "PREGNANCY_ONGOING"
    NO_OVULATION_EVIDENCE = "NO_OVULATION_EVIDENCE"
    HORMONAL_CONTRACEPTION = "HORMONAL_CONTRACEPTION"


class ContextFlag(StrEnum):
    """Codes only (DD-016 interim). Reviewed wording is a later milestone."""

    HORMONAL_CONTRACEPTION_ACTIVE = "HORMONAL_CONTRACEPTION_ACTIVE"
    UNVERIFIED_RECORDS_USED = "UNVERIFIED_RECORDS_USED"
    PROBABLE_MISSED_LOGS = "PROBABLE_MISSED_LOGS"
    DRIFT_DETECTED = "DRIFT_DETECTED"
    PERIOD_OVERDUE = "PERIOD_OVERDUE"
    SMALL_SAMPLE_WIDENED = "SMALL_SAMPLE_WIDENED"
    OVERLAPPING_RECORDS_CONSOLIDATED = "OVERLAPPING_RECORDS_CONSOLIDATED"
    BBT_SHIFT_USED = "BBT_SHIFT_USED"
    LH_SURGE_USED = "LH_SURGE_USED"
    CALENDAR_ONLY = "CALENDAR_ONLY"
    CONFLICTING_EVIDENCE = "CONFLICTING_EVIDENCE"


class DisclaimerCode(StrEnum):
    """Mandatory on every prediction (REP-037, REP-038)."""

    ESTIMATE_NOT_GUARANTEE = "ESTIMATE_NOT_GUARANTEE"
    NOT_CONTRACEPTION = "NOT_CONTRACEPTION"


class CalibrationBasis(StrEnum):
    ROLLING_ORIGIN = "ROLLING_ORIGIN"
    LEAVE_ONE_OUT = "LEAVE_ONE_OUT"
    WIDENED_SMALL_SAMPLE = "WIDENED_SMALL_SAMPLE"
    #: A band built from the rule's own stated spread: no coverage is claimed for it.
    RULE_SPREAD = "RULE_SPREAD"


class IntervalBand(ContractModel):
    """A prediction interval at a stated nominal level (distribution-free, calibrated on her own residuals)."""

    #: Nominal coverage; null when the band is a rule's stated spread, which claims none.
    level: float | None = Field(default=None, gt=0, lt=1)
    lower: date
    upper: date


class DataQuality(ContractModel):
    accepted_interval_count: int = 0
    used_interval_count: int = 0
    set_aside_interval_count: int = 0
    days_since_last_period_start: int | None = None
    interval_median_days: float | None = None
    interval_mad_days: float | None = None
    interval_range_days: int | None = None
    unverified_share: float | None = Field(default=None, ge=0, le=1)
    #: Fertility analysis only: how many temperature readings and positive ovulation tests the estimate used.
    bbt_reading_count: int | None = None
    lh_positive_count: int | None = None
    #: Records the assessment dropped as overlapping, of which the earliest was kept as one period.
    recovered_record_ids: list[str] = Field(default_factory=list)
    #: Records treated as a second log of an earlier period that started within a few days.
    merged_record_ids: list[str] = Field(default_factory=list)


class ModelContribution(ContractModel):
    model_id: str
    model_version: str
    weight: float = Field(ge=0, le=1)
    forecast_interval_days: float | None = None
    backtest_mean_absolute_error_days: float | None = None
    backtest_points: int = 0


class BacktestSummary(ContractModel):
    """How the engine's own method would have predicted her earlier cycles (rolling origin)."""

    points: int = 0
    mean_absolute_error_days: float | None = None
    naive_last_interval_error_days: float | None = None
    skill_vs_naive: float | None = None
    interval_hits: int = 0
    interval_trials: int = 0


class PredictionCandidate(ContractModel):
    type: PredictionType
    predicted_date: date

    @field_validator("predicted_date", mode="before")
    @classmethod
    def validate_predicted_date(cls, value: object) -> date:
        if isinstance(value, datetime):
            raise TypeError("Predicted date must not contain a time")

        if isinstance(value, date):
            return value

        return validate_calendar_date(value)

    confidence: float | None = Field(default=None, ge=0, le=1)
    intervals: list[IntervalBand] = Field(default_factory=list, max_length=4)
    calibration_basis: CalibrationBasis | None = None
    model_contributions: list[ModelContribution] = Field(default_factory=list, max_length=16)
    context_flags: list[ContextFlag] = Field(default_factory=list)
    disclaimers: list[DisclaimerCode] = Field(default_factory=list)
    evidence_record_ids: list[str] = Field(default_factory=list)
    explanation: str
    limitations: list[str] = Field(default_factory=list)
    algorithm_version: str


class ReproductiveIntelligenceOutput(ContractModel):
    schema_version: str = "1.0"
    status: AnalysisStatus
    analyzed_on: date
    cycle_analysis: CycleAnalysis

    @field_validator("analyzed_on", mode="before")
    @classmethod
    def validate_analyzed_on(cls, value: object) -> date:
        if isinstance(value, datetime):
            raise TypeError("Analysis date must not contain a time")

        if isinstance(value, date):
            return value

        return validate_calendar_date(value)

    predictions: list[PredictionCandidate] = Field(
        default_factory=list
    )
    #: SHA-256 of the exact request bytes the service received; the backend checks it equals what it sent.
    request_sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    abstention_reasons: list[AbstentionReason] = Field(default_factory=list)
    data_quality: DataQuality | None = None
    backtest: BacktestSummary | None = None
    context_flags: list[ContextFlag] = Field(default_factory=list)
    disclaimers: list[DisclaimerCode] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    algorithm_version: str
