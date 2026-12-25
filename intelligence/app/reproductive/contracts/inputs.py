
from __future__ import annotations

import re
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
)

CALENDAR_DATE_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class RecordSource(StrEnum):
    USER_ENTERED = "USER_ENTERED"
    AI_EXTRACTED = "AI_EXTRACTED"
    CLINICIAN_ENTERED = "CLINICIAN_ENTERED"
    DEVICE_IMPORTED = "DEVICE_IMPORTED"
    SYSTEM_GENERATED = "SYSTEM_GENERATED"


class VerificationStatus(StrEnum):
    UNVERIFIED = "UNVERIFIED"
    USER_CONFIRMED = "USER_CONFIRMED"
    CLINICIAN_CONFIRMED = "CLINICIAN_CONFIRMED"
    REJECTED = "REJECTED"


class BleedingIntensity(StrEnum):
    SPOTTING = "SPOTTING"
    LIGHT = "LIGHT"
    MEDIUM = "MEDIUM"
    HEAVY = "HEAVY"


class ObservationType(StrEnum):
    BASAL_BODY_TEMPERATURE = "BASAL_BODY_TEMPERATURE"
    CERVICAL_MUCUS = "CERVICAL_MUCUS"
    CERVICAL_OBSERVATION = "CERVICAL_OBSERVATION"
    OVULATION_TEST = "OVULATION_TEST"
    SPOTTING = "SPOTTING"
    INTERMENSTRUAL_BLEEDING = "INTERMENSTRUAL_BLEEDING"
    FERTILITY_INDICATOR = "FERTILITY_INDICATOR"
    OTHER = "OTHER"


class ObservationValueCode(StrEnum):
    DRY = "DRY"
    STICKY = "STICKY"
    CREAMY = "CREAMY"
    WATERY = "WATERY"
    EGG_WHITE = "EGG_WHITE"
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    SOFT = "SOFT"
    FIRM = "FIRM"
    OPEN = "OPEN"
    CLOSED = "CLOSED"
    POSITIVE = "POSITIVE"
    NEGATIVE = "NEGATIVE"
    INVALID = "INVALID"
    INCONCLUSIVE = "INCONCLUSIVE"
    LIGHT = "LIGHT"
    MODERATE = "MODERATE"
    HEAVY = "HEAVY"
    PRESENT = "PRESENT"
    ABSENT = "ABSENT"
    UNKNOWN = "UNKNOWN"


class TemperatureUnit(StrEnum):
    CELSIUS = "CELSIUS"
    FAHRENHEIT = "FAHRENHEIT"


class MeasurementMethod(StrEnum):
    ORAL = "ORAL"
    VAGINAL = "VAGINAL"
    RECTAL = "RECTAL"
    WEARABLE = "WEARABLE"
    OTHER = "OTHER"


class ContractModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )


def validate_calendar_date(value: Any) -> date:
    if not isinstance(value, str):
        # ValueError, not TypeError: a request with a number where a date belongs is a validation error (422),
        # never an unhandled exception.
        raise ValueError("Date must be a YYYY-MM-DD string")  # noqa: TRY004

    if not CALENDAR_DATE_PATTERN.fullmatch(value):
        raise ValueError("Date must use YYYY-MM-DD format")

    try:
        parsed = date.fromisoformat(value)
    except ValueError as error:
        raise ValueError("Invalid calendar date") from error

    if parsed.isoformat() != value:
        raise ValueError("Invalid calendar date")

    return parsed


class CycleHistoryRecord(ContractModel):
    id: str = Field(min_length=1, max_length=128)
    period_start: date
    period_end: date | None = None
    bleeding_intensity: BleedingIntensity | None = None
    source: RecordSource
    verification: VerificationStatus

    @field_validator("period_start", "period_end", mode="before")
    @classmethod
    def validate_dates(cls, value: Any) -> Any:
        if value is None:
            return None
        return validate_calendar_date(value)



class ReproductiveObservationRecord(ContractModel):
    id: str = Field(min_length=1, max_length=128)
    cycle_record_id: str | None = Field(
        default=None,
        max_length=128,
    )
    type: ObservationType
    observed_on: date
    observed_at: datetime | None = None
    value_code: ObservationValueCode | None = None
    numeric_value: Decimal | None = Field(
        default=None,
        max_digits=8,
        decimal_places=4,
    )
    temperature_unit: TemperatureUnit | None = None
    measurement_method: MeasurementMethod | None = None
    source: RecordSource
    verification: VerificationStatus

    @field_validator("observed_on", mode="before")
    @classmethod
    def validate_observation_date(cls, value: Any) -> date:
        return validate_calendar_date(value)

    @field_validator("observed_at")
    @classmethod
    def validate_observation_timestamp(
        cls,
        value: datetime | None,
    ) -> datetime | None:
        if value is not None and value.tzinfo is None:
            raise ValueError(
                "observed_at must include a timezone"
            )
        return value


class ContraceptionMethodCode(StrEnum):
    """Methods the engine may see as context. Codes only; the engine draws no clinical conclusion from them."""

    COMBINED_PILL = "COMBINED_PILL"
    PROGESTOGEN_ONLY_PILL = "PROGESTOGEN_ONLY_PILL"
    HORMONAL_IUD = "HORMONAL_IUD"
    COPPER_IUD = "COPPER_IUD"
    IMPLANT = "IMPLANT"
    INJECTION = "INJECTION"
    PATCH = "PATCH"
    VAGINAL_RING = "VAGINAL_RING"
    OTHER = "OTHER"


#: The methods that act through hormones. Which of them stop ovulation is DD-016; until then all are treated alike.
HORMONAL_METHODS = frozenset(
    ContraceptionMethodCode(code)
    for code in ("COMBINED_PILL", "PROGESTOGEN_ONLY_PILL", "HORMONAL_IUD", "IMPLANT", "INJECTION", "PATCH", "VAGINAL_RING")
)


class ReproductiveContext(ContractModel):
    """Life-stage context assembled by the backend (DD-016 interim, M7.2 D8)."""

    ongoing_pregnancy: bool = False
    active_contraception: list[ContraceptionMethodCode] = Field(
        default_factory=list,
        max_length=16,
    )
    #: Sent for a fertility analysis only (R-57): the latest day a hormonal method she no longer uses can have ended.
    #: Left out of a request when there is none, so that requests without it read as before.
    hormonal_contraception_ended_on: date | None = Field(default=None, exclude_if=lambda value: value is None)


class FertilityParameters(ContractModel):
    """Every number the fertility methods depend on, supplied by an approved registry rule (M7.2 REP-040).

    There are deliberately no defaults and no ranges that suggest a typical value: what a luteal phase, a
    fertile span or a temperature shift is, is clinical content owned by a reviewed rule (GOV-030). The ranges
    below only keep a malformed rule from producing nonsense; they are not clinical guidance.
    """

    luteal_phase_days: int = Field(ge=1, le=30)
    luteal_phase_spread_days: int = Field(ge=0, le=10)
    fertile_days_before_ovulation: int = Field(ge=0, le=14)
    fertile_days_after_ovulation: int = Field(ge=0, le=7)
    bbt_baseline_days: int = Field(ge=3, le=10)
    bbt_min_rise_celsius: float = Field(ge=0.05, le=1.0)
    bbt_sustained_days: int = Field(ge=2, le=6)
    bbt_ovulation_offset_days: int = Field(ge=0, le=3)
    bbt_offset_spread_days: int = Field(ge=0, le=3)
    bbt_min_readings_per_cycle: int = Field(ge=5, le=40)
    lh_ovulation_offset_days: int = Field(ge=0, le=3)
    lh_offset_spread_days: int = Field(ge=0, le=3)
    max_interval_range_days_for_calendar: int = Field(ge=1, le=60)


class ReproductiveIntelligenceInput(ContractModel):
    schema_version: str = Field(
        default="1.0",
        pattern=r"^1\.0$",
    )
    analysis_date: date
    cycle_history: list[CycleHistoryRecord] = Field(
        default_factory=list,
        max_length=500,
    )
    observations: list[ReproductiveObservationRecord] = Field(
        default_factory=list,
        max_length=5000,
    )
    context: ReproductiveContext = Field(default_factory=ReproductiveContext)
    #: Present only for a fertility analysis; absent means the next-period analysis.
    fertility: FertilityParameters | None = None

    @field_validator("analysis_date", mode="before")
    @classmethod
    def validate_analysis_date(cls, value: Any) -> date:
        return validate_calendar_date(value)

