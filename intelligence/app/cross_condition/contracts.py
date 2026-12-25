"""Contract ``cxi-analyses/1`` (M11.3 stage C; ADR-084).

**Only numbers cross** (plan D2): counts, days and values, with an opaque identifier per test. No name, word, record
identifier or date is accepted. Every threshold is in the request, taken from an approved relationship (D3).

**Anything over time is descriptive** (owner D12): the results for a series, a pair of series and a personal baseline have
no verdict, p-value or interval, and there is no field to put one in. Only the window-against-days test states a verdict.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field

from app.reproductive.contracts.inputs import ContractModel

CONTRACT = "cxi-analyses/1"
MAX_TESTS = 40
MAX_VALUES = 1200

Identifier = Annotated[str, Field(pattern=r"^t[0-9]{1,3}$")]
Count = Annotated[int, Field(ge=0, le=100_000, strict=True)]
AtLeastOne = Annotated[int, Field(ge=1, le=100_000, strict=True)]
Value = Annotated[float, Field(allow_inf_nan=False, ge=-1e12, le=1e12)]
Values = Annotated[list[Value], Field(max_length=MAX_VALUES)]


class ExposureTest(ContractModel):
    id: Identifier
    kind: Literal["exposure"]
    days_with_event_in: Count
    days_with_event: Count
    days_in: Count
    days: Count
    alpha: float = Field(gt=0, lt=1, allow_inf_nan=False)
    min_events: AtLeastOne


class FrequencyTest(ContractModel):
    id: Identifier
    kind: Literal["frequency"]
    counts: Annotated[list[Count], Field(max_length=MAX_VALUES)]


class SeriesTest(ContractModel):
    id: Identifier
    kind: Literal["series"]
    values: Values


class PairTest(ContractModel):
    id: Identifier
    kind: Literal["pair"]
    first: Values
    second: Values
    min_pairs: AtLeastOne


class BaselineTest(ContractModel):
    id: Identifier
    kind: Literal["baseline"]
    history: Values
    recent: Values
    spread_multiple: float = Field(gt=0, le=100, allow_inf_nan=False)
    min_spread: float = Field(ge=0, le=1e12, allow_inf_nan=False)
    min_history: AtLeastOne
    min_recent: AtLeastOne


Test = Annotated[ExposureTest | FrequencyTest | SeriesTest | PairTest | BaselineTest, Field(discriminator="kind")]


class AnalysesInput(ContractModel):
    contract: Literal["cxi-analyses/1"]
    tests: Annotated[list[Test], Field(min_length=1, max_length=MAX_TESTS)]


class ExposureResult(ContractModel):
    id: Identifier
    kind: Literal["exposure"]
    # after correction across every exposure test in the request (D5)
    verdict: Literal["MORE_THAN_EXPECTED", "LESS_THAN_EXPECTED", "NO_CLEAR_DIFFERENCE", "NOT_ENOUGH_DATA", "TOO_LARGE"]
    observed: float | None
    expected: float | None
    p_value: float | None
    interval_low: float | None
    interval_high: float | None


class FrequencyResult(ContractModel):
    id: Identifier
    kind: Literal["frequency"]
    status: Literal["COMPUTED", "NOT_ENOUGH_DATA"]
    periods: int
    total: int | None
    periods_with_any: int | None
    mean: float | None
    median: float | None
    minimum: int | None
    maximum: int | None


class SeriesResult(ContractModel):
    id: Identifier
    kind: Literal["series"]
    status: Literal["COMPUTED", "NOT_ENOUGH_DATA"]
    points: int
    first: float | None
    last: float | None
    minimum: float | None
    maximum: float | None
    median: float | None
    # the medians of the first and second halves of the stated period; no direction is named
    earlier_median: float | None
    later_median: float | None


class PairResult(ContractModel):
    id: Identifier
    kind: Literal["pair"]
    status: Literal["COMPUTED", "NOT_ENOUGH_DATA", "TOO_LARGE"]
    pairs: int
    tau: float | None


class BaselineResult(ContractModel):
    id: Identifier
    kind: Literal["baseline"]
    status: Literal["COMPUTED", "NOT_ENOUGH_DATA"]
    usual: float | None
    spread: float | None
    threshold: float | None
    recent_median: float | None
    # where each recent value sits against her earlier band: a description of the record, not a verdict on the period
    positions: list[Literal["ABOVE_HER_USUAL", "BELOW_HER_USUAL", "WITHIN_HER_USUAL"]]


Result = Annotated[ExposureResult | FrequencyResult | SeriesResult | PairResult | BaselineResult, Field(discriminator="kind")]


class AnalysesOutput(ContractModel):
    contract: Literal["cxi-analyses/1"]
    request_sha256: str | None = None
    results: list[Result]
