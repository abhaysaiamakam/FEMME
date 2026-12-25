"""Small builders for engine tests: histories from interval lengths."""

from __future__ import annotations

from datetime import date, timedelta

from app.reproductive.contracts.inputs import ReproductiveIntelligenceInput

START = date(2026, 1, 1)


def history(
    intervals: list[int],
    *,
    start: date = START,
    verification: str = "USER_CONFIRMED",
    with_end: bool = True,
) -> list[dict[str, str]]:
    """Cycle records whose start-to-start intervals are exactly `intervals` (len + 1 records)."""

    records: list[dict[str, str]] = []
    current = start
    for index in range(len(intervals) + 1):
        record = {
            "id": f"c{index:03d}",
            "period_start": current.isoformat(),
            "source": "USER_ENTERED",
            "verification": verification,
        }
        if with_end:
            record["period_end"] = (current + timedelta(days=4)).isoformat()
        records.append(record)
        if index < len(intervals):
            current += timedelta(days=intervals[index])
    return records


def payload(
    intervals: list[int],
    *,
    elapsed: int = 1,
    start: date = START,
    verification: str = "USER_CONFIRMED",
    context: dict | None = None,
    extra_records: list[dict] | None = None,
) -> ReproductiveIntelligenceInput:
    records = history(intervals, start=start, verification=verification, with_end=False)
    latest = date.fromisoformat(records[-1]["period_start"])
    # Earlier periods have an end date (in the past); the latest one is ongoing, as the product records it.
    for record in records[:-1]:
        record["period_end"] = (date.fromisoformat(record["period_start"]) + timedelta(days=4)).isoformat()
    body: dict = {
        "analysis_date": (latest + timedelta(days=elapsed)).isoformat(),
        "cycle_history": records + (extra_records or []),
    }
    if context is not None:
        body["context"] = context
    return ReproductiveIntelligenceInput.model_validate(body)


# ---- fertility (M7.2, REP-040) -------------------------------------------------------------------------------
from app.reproductive.evaluation.fertility_simulator import MATCHED_PARAMETERS


def temperature(identifier: str, day: date, celsius: float, *, unit: str = "CELSIUS", verification: str = "UNVERIFIED") -> dict:
    return {
        "id": identifier, "type": "BASAL_BODY_TEMPERATURE", "observed_on": day.isoformat(), "numeric_value": f"{celsius:.2f}",
        "temperature_unit": unit, "source": "DEVICE_IMPORTED", "verification": verification,
    }


def ovulation_test(identifier: str, day: date, positive: bool, *, verification: str = "UNVERIFIED") -> dict:
    return {
        "id": identifier, "type": "OVULATION_TEST", "observed_on": day.isoformat(), "value_code": "POSITIVE" if positive else "NEGATIVE",
        "source": "USER_ENTERED", "verification": verification,
    }


def charted_cycle(first_day: date, days: int, shift_from_day: int | None, *, rise: float = 0.35, base: float = 36.4, skip: set[int] | None = None) -> list[dict]:
    """A daily chart from `first_day` for `days` days; readings from `shift_from_day` (0-based) sit `rise` higher."""

    readings = []
    for offset in range(days):
        if skip and offset in skip:
            continue
        value = base + (0.01 * (offset % 3)) + (rise if shift_from_day is not None and offset >= shift_from_day else 0.0)
        readings.append(temperature(f"t{offset}", first_day + timedelta(days=offset), value))
    return readings


def fertility_payload(
    intervals: list[int],
    *,
    elapsed: int,
    observations: list[dict] | None = None,
    parameters=None,
    context: dict | None = None,
) -> ReproductiveIntelligenceInput:
    base = payload(intervals, elapsed=elapsed, context=context)
    body = base.model_dump(mode="json")
    body["observations"] = observations or []
    body["fertility"] = (parameters or MATCHED_PARAMETERS).model_dump()
    return ReproductiveIntelligenceInput.model_validate(body)
