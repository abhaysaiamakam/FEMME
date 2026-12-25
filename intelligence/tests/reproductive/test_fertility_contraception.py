"""R-57: no fertility estimate under hormonal contraception (owner decisions D1 to D3). Synthetic data."""

from __future__ import annotations

from datetime import date, timedelta
from itertools import accumulate

import pytest

from app.reproductive.contracts.outputs import (
    AbstentionReason,
    AnalysisStatus,
    ContextFlag,
)
from app.reproductive.fertility.engine import analyse_fertility
from tests.reproductive.builders import START, fertility_payload, ovulation_test

HORMONAL = ["COMBINED_PILL", "PROGESTOGEN_ONLY_PILL", "HORMONAL_IUD", "IMPLANT", "INJECTION", "PATCH", "VAGINAL_RING"]
STEADY = [28, 29, 27, 30, 28, 29, 28, 27, 29, 28]


def starts(intervals: list[int]) -> list[date]:
    return [START + timedelta(days=offset) for offset in accumulate(intervals, initial=0)]


def run(intervals=STEADY, *, elapsed=5, context=None, observations=None):
    return analyse_fertility(fertility_payload(intervals, elapsed=elapsed, context=context, observations=observations))


@pytest.mark.parametrize("method", HORMONAL)
def test_every_hormonal_method_holds_the_estimate_back_even_with_a_positive_test(method):
    latest = starts(STEADY)[-1]
    for observations in ([], [ovulation_test("lh-1", latest + timedelta(days=3), True)]):
        output = run(context={"active_contraception": ["COPPER_IUD", method]}, observations=observations)
        assert output.status is AnalysisStatus.NOT_APPLICABLE
        assert output.abstention_reasons == [AbstentionReason.HORMONAL_CONTRACEPTION]
        assert output.predictions == []
        assert output.limitations


@pytest.mark.parametrize("methods", [[], ["COPPER_IUD"], ["OTHER"]])
def test_other_methods_and_none_do_not_hold_it_back(methods):
    assert run(context={"active_contraception": methods}).status is AnalysisStatus.GENERATED


def test_a_recorded_pregnancy_is_the_reason_given_first():
    output = run(context={"ongoing_pregnancy": True, "active_contraception": ["COMBINED_PILL"]})
    assert output.abstention_reasons == [AbstentionReason.PREGNANCY_ONGOING]


def test_the_calendar_uses_only_periods_that_started_after_it_ended():
    days = starts(STEADY)
    three_since = run(context={"hormonal_contraception_ended_on": days[7].isoformat()})   # a start on that day is not after
    assert three_since.status is AnalysisStatus.INSUFFICIENT_DATA
    assert three_since.abstention_reasons == [AbstentionReason.NO_OVULATION_EVIDENCE]
    assert any("since hormonal contraception ended" in text for text in three_since.limitations)
    four_since = run(context={"hormonal_contraception_ended_on": (days[7] - timedelta(days=1)).isoformat()})
    assert four_since.status is AnalysisStatus.GENERATED
    assert ContextFlag.CALENDAR_ONLY in four_since.context_flags


def test_bleeds_from_before_it_ended_do_not_shape_the_calendar_estimate():
    intervals = [45, 21, 45, 21, 28, 28, 28, 28]
    assert run(intervals).abstention_reasons == [AbstentionReason.NO_OVULATION_EVIDENCE]     # too varied as recorded
    ended = starts(intervals)[4] - timedelta(days=1)
    assert run(intervals, context={"hormonal_contraception_ended_on": ended.isoformat()}).status is AnalysisStatus.GENERATED


def test_her_own_readings_count_only_if_taken_after_it_ended():
    latest = starts(STEADY)[-1]
    test_day = latest + timedelta(days=11)
    observations = [ovulation_test("lh-1", test_day, True)]
    after = run(elapsed=14, observations=observations, context={"hormonal_contraception_ended_on": (test_day - timedelta(days=1)).isoformat()})
    assert after.status is AnalysisStatus.GENERATED
    assert ContextFlag.LH_SURGE_USED in after.context_flags
    during = run(elapsed=14, observations=observations, context={"hormonal_contraception_ended_on": test_day.isoformat()})
    assert during.status is AnalysisStatus.INSUFFICIENT_DATA
    assert during.predictions == []
