"""Boundary and arithmetic tests for the fertility mechanism, written against surviving mutants (M7.2 stage E).

Every number here is a SYNTHETIC test value, never guidance. The expected values are worked out by hand in the test
(not read back from the code under test), so a changed operator or constant is noticed.
"""

from datetime import date, timedelta

import pytest

from app.reproductive.contracts.inputs import ReproductiveObservationRecord
from app.reproductive.contracts.outputs import AbstentionReason, AnalysisStatus
from app.reproductive.evaluation.fertility_simulator import MATCHED_PARAMETERS as P
from app.reproductive.fertility.engine import (
    _calendar_evidence,
    _fuse,
    analyse_fertility,
)
from app.reproductive.fertility.evidence import (
    IMPLAUSIBLE_ABOVE_CELSIUS,
    IMPLAUSIBLE_BELOW_CELSIUS,
    DailyReading,
    OvulationEvidence,
    daily_temperatures,
    detect_bbt_shift,
    first_lh_surge,
)
from tests.reproductive.builders import (
    fertility_payload,
    ovulation_test,
    temperature,
)

DAY0 = date(2026, 3, 1)


def parsed(records: list[dict]) -> list[ReproductiveObservationRecord]:
    return [ReproductiveObservationRecord.model_validate(record) for record in records]


def chart(values: list[float]) -> list[DailyReading]:
    records = parsed([temperature(f"t{i}", DAY0 + timedelta(days=i), value) for i, value in enumerate(values)])
    return daily_temperatures(records, {r.id for r in records}, DAY0, DAY0 + timedelta(days=len(values)))


def evidence(method: str, estimate: date, spread: int, lower: date | None = None, upper: date | None = None) -> OvulationEvidence:
    return OvulationEvidence(method=method, estimate=estimate, spread_days=spread, evidence_ids=("x",), lower=lower, upper=upper)


# ---- evidence -------------------------------------------------------------------------------------------------------

def test_a_band_is_explicit_only_when_both_ends_are_given():
    day = date(2026, 3, 10)
    assert evidence("m", day, 2, lower=day - timedelta(days=5)).band == (day - timedelta(days=2), day + timedelta(days=2))
    assert evidence("m", day, 2, upper=day + timedelta(days=5)).band == (day - timedelta(days=2), day + timedelta(days=2))
    assert evidence("m", day, 2, lower=day - timedelta(days=5), upper=day + timedelta(days=4)).band == (day - timedelta(days=5), day + timedelta(days=4))


@pytest.mark.parametrize("celsius, kept", [
    (IMPLAUSIBLE_BELOW_CELSIUS, True), (IMPLAUSIBLE_BELOW_CELSIUS - 0.01, False),
    (IMPLAUSIBLE_ABOVE_CELSIUS, True), (IMPLAUSIBLE_ABOVE_CELSIUS + 0.01, False),
])
def test_a_temperature_exactly_at_the_plausible_limit_is_kept_and_just_beyond_it_is_not(celsius, kept):
    assert len(chart([celsius])) == (1 if kept else 0)


def shifted(prefix: int, rise: float, total: int = 9) -> list[float]:
    return [36.40] * prefix + [round(36.40 + rise, 4)] * (total - prefix)


def test_the_minimum_number_of_readings_is_inclusive():
    values = shifted(6, 0.30)                       # 6 baseline + 3 raised = 9 readings
    assert detect_bbt_shift(chart(values), P.model_copy(update={"bbt_min_readings_per_cycle": 9})) is not None
    assert detect_bbt_shift(chart(values), P.model_copy(update={"bbt_min_readings_per_cycle": 10})) is None


def test_a_rise_exactly_as_large_as_the_rules_minimum_counts_and_a_smaller_one_does_not():
    minimum = P.model_copy(update={"bbt_min_readings_per_cycle": 9, "bbt_min_rise_celsius": 0.20})
    assert detect_bbt_shift(chart(shifted(6, 0.20)), minimum) is not None
    assert detect_bbt_shift(chart(shifted(6, 0.19)), minimum) is None
    assert detect_bbt_shift(chart(shifted(6, 0.21)), minimum) is not None


def test_a_rise_is_measured_from_the_mean_of_the_baseline_not_the_first_reading():
    values = [36.0, 36.6, 36.4, 36.4, 36.4, 36.4] + [36.62] * 3          # mean of baseline 36.37 ... rise 0.25
    assert detect_bbt_shift(chart(values), P.model_copy(update={"bbt_min_readings_per_cycle": 9, "bbt_min_rise_celsius": 0.24})) is not None
    assert detect_bbt_shift(chart(values), P.model_copy(update={"bbt_min_readings_per_cycle": 9, "bbt_min_rise_celsius": 0.27})) is None


def test_positive_ovulation_tests_count_from_the_first_to_the_last_day_of_the_cycle_inclusive():
    first, last = DAY0, DAY0 + timedelta(days=10)
    rows = parsed([
        ovulation_test("before", first - timedelta(days=1), True),
        ovulation_test("on-first", first, True),
        ovulation_test("on-last", last, True),
        ovulation_test("after", last + timedelta(days=1), True),
    ])
    found, count = first_lh_surge(rows, {r.id for r in rows}, first, last, P)
    assert count == 2 and found is not None and found.evidence_ids == ("on-first",)
    only_edges = [r for r in rows if r.id in {"before", "after"}]
    assert first_lh_surge(only_edges, {r.id for r in only_edges}, first, last, P) == (None, 0)


# ---- fusing two methods ---------------------------------------------------------------------------------------------

def test_two_methods_are_weighted_by_the_inverse_square_of_their_stated_half_width_plus_half_a_day():
    ref = date(2026, 3, 15)
    tight = evidence("fertility_bbt_shift", ref, 1)                                # band 2 days wide, half width 1
    wide = evidence("fertility_calendar", ref + timedelta(days=2), 3)              # band 6 days wide, half width 3
    point, lower, upper, weights, conflict = _fuse([tight, wide])
    raw_tight, raw_wide = 1 / (1.5 ** 2), 1 / (3.5 ** 2)
    assert weights["fertility_bbt_shift"] == pytest.approx(raw_tight / (raw_tight + raw_wide))
    assert weights["fertility_calendar"] == pytest.approx(raw_wide / (raw_tight + raw_wide))
    assert sum(weights.values()) == pytest.approx(1.0)
    # offset of the point from the earlier estimate = 0.155 * 2 days = 0.31, which rounds down to the earlier day
    assert point == ref
    assert lower == ref - timedelta(days=1) and upper == ref + timedelta(days=5)
    assert conflict is False                                                       # 2 days apart, spreads 1 + 3


def test_the_point_moves_to_the_later_estimate_once_its_weighted_share_rounds_up():
    ref = date(2026, 3, 15)
    a = evidence("fertility_bbt_shift", ref, 1)
    b = evidence("fertility_lh_surge", ref + timedelta(days=3), 1)                 # equal weights: offset 1.5 days
    point, *_ = _fuse([a, b])
    assert point == ref + timedelta(days=2)                                        # 1.5 rounds half up to 2
    c = evidence("fertility_lh_surge", ref + timedelta(days=2), 1)                 # offset 1.0
    assert _fuse([a, c])[0] == ref + timedelta(days=1)


@pytest.mark.parametrize("gap, spreads, conflict", [(2, (1, 1), False), (3, (1, 1), True), (1, (1, 1), False), (4, (2, 2), False), (5, (2, 2), True), (0, (1, 1), False)])
def test_two_methods_conflict_only_when_further_apart_than_their_spreads_added_together(gap, spreads, conflict):
    ref = date(2026, 3, 15)
    result = _fuse([evidence("fertility_bbt_shift", ref, spreads[0]), evidence("fertility_lh_surge", ref + timedelta(days=gap), spreads[1])])
    assert result[4] is conflict


# ---- the calendar method's own gate ---------------------------------------------------------------------------------

def test_the_calendar_estimate_needs_cycle_lengths_within_the_rules_range_inclusive():
    body = fertility_payload([28, 29, 27, 30, 28, 29, 28, 27, 29, 28], elapsed=10)
    limit = P.max_interval_range_days_for_calendar
    assert _calendar_evidence(body, P, limit)[0] is not None
    assert _calendar_evidence(body, P, limit + 1)[0] is None
    assert _calendar_evidence(body, P, None)[0] is None


def test_the_latest_period_may_be_exactly_a_year_old_and_no_older():
    ok = fertility_payload([28, 29, 27, 30, 28, 29], elapsed=365)
    assert AbstentionReason.STALE_HISTORY not in analyse_fertility(ok).abstention_reasons
    old = fertility_payload([28, 29, 27, 30, 28, 29], elapsed=366)
    assert analyse_fertility(old).abstention_reasons == [AbstentionReason.STALE_HISTORY]
    assert analyse_fertility(old).status is AnalysisStatus.INSUFFICIENT_DATA


def test_no_module_hardcodes_a_fertility_number_every_clinical_parameter_arrives_with_the_request():
    """TD-79: numbers of this kind belong to a reviewed registry rule (D1), never to a constant in the service."""

    import ast
    from pathlib import Path

    forbidden = ("LUTEAL", "FERTILE_WINDOW", "OVULATION_OFFSET", "BBT_MIN_RISE", "LH_OFFSET")
    found: list[str] = []
    for source in (Path(__file__).resolve().parents[2] / "app" / "reproductive").rglob("*.py"):
        for node in ast.parse(source.read_text()).body:
            targets = node.targets if isinstance(node, ast.Assign) else [node.target] if isinstance(node, ast.AnnAssign) else []
            for target in targets:
                if isinstance(target, ast.Name) and target.id.isupper() and any(word in target.id for word in forbidden):
                    found.append(f"{source.name}:{target.id}")
    assert found == []
