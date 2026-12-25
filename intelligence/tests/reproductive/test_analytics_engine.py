"""Descriptive cycle analytics: history, variability, trends, patterns (M7.3 stage A).

Expected values are worked out by hand in the tests (counted dates, closed formulas, naive reference code), never read
back from the code under test. Synthetic data only.
"""

import json
import random
from datetime import date, timedelta
from math import sqrt
from statistics import mean, median

import pytest

from app.reproductive.analytics.contracts import (
    AnalyticsStatus,
    CycleAnalyticsInput,
    CycleState,
    FlagStatus,
    LimitationCode,
    PatternKind,
    PatternStatus,
    TrendDirection,
    TrendSeries,
)
from app.reproductive.analytics.engine import analyse_cycles, detect_patterns
from app.reproductive.analytics.evaluation import build_input
from app.reproductive.contracts.outputs import ExclusionReason


def record(identifier: str, start: str, end: str | None = None, *, verification: str = "USER_CONFIRMED") -> dict:
    out = {"id": identifier, "period_start": start, "source": "USER_ENTERED", "verification": verification}
    if end:
        out["period_end"] = end
    return out


def request(records: list[dict], observations: list[dict] | None = None, *, analysis_date: str = "2026-12-31", **extra) -> CycleAnalyticsInput:
    return CycleAnalyticsInput.model_validate({"analysis_date": analysis_date, "cycle_history": records, "observations": observations or [], **extra})


def rows(output):
    return {row.record_id: row for row in output.history}


# ---- REP-003 and REP-007: the history, with lengths worked out by hand ---------------------------------------------------

def test_cycle_lengths_are_counted_start_to_start_across_months_a_leap_day_and_a_year_end():
    output = analyse_cycles(request([
        record("a", "2024-01-30", "2024-02-03"),
        record("b", "2024-02-28", "2024-03-03"),       # 29 days after a (Jan 30 to Feb 28: 1 + 28)
        record("c", "2024-03-28", "2024-04-01"),       # 29 days after b (2024 is a leap year: Feb has 29 days)
        record("d", "2024-04-25", "2024-04-29"),       # 28 days after c (Mar 28 to Apr 25: 3 + 25)
        record("e", "2025-12-20", "2025-12-24"),       # about 604 days later: counted, not capped
        record("f", "2026-01-17", "2026-01-21"),       # 28 days after e across the new year
    ]))
    got = rows(output)
    assert [got[key].interval_to_next_days for key in "abcdef"] == [29, 29, 28, (date(2025, 12, 20) - date(2024, 4, 25)).days, 28, None]
    assert (date(2025, 12, 20) - date(2024, 4, 25)).days == 604
    assert [got[key].period_length_days for key in "abcdef"] == [5, 5, 5, 5, 5, 5]


def test_period_length_counts_both_end_days_and_is_absent_without_an_end_and_never_invented():
    output = analyse_cycles(request([record("a", "2025-12-30", "2026-01-03"), record("b", "2026-01-27"), record("c", "2026-02-24", "2026-02-24")]))
    got = rows(output)
    assert got["a"].period_length_days == 5 and got["b"].period_length_days is None and got["c"].period_length_days == 1
    assert LimitationCode.PERIOD_END_MISSING in output.limitations


def test_every_exclusion_is_reported_with_its_reason_and_excluded_records_never_enter_an_interval():
    output = analyse_cycles(request([
        record("ok1", "2026-01-01", "2026-01-05"),
        record("inverted", "2026-01-20", "2026-01-15"),
        record("ok2", "2026-01-29", "2026-02-02"),
        record("rejected", "2026-02-10", "2026-02-12", verification="REJECTED"),
        record("ok3", "2026-02-26", "2026-03-02"),
        record("future", "2027-06-01", "2027-06-05"),
        record("dup", "2026-03-20", "2026-03-24"),
        record("dup", "2026-03-21", "2026-03-25"),
    ], analysis_date="2026-04-10"))
    got = [(row.record_id, row.state, row.exclusion_reason) for row in output.history]
    reasons = {(identifier, reason) for identifier, state, reason in got if state is CycleState.EXCLUDED}
    assert reasons == {
        ("inverted", ExclusionReason.INVALID_PERIOD_ORDER), ("rejected", ExclusionReason.REJECTED_RECORD),
        ("future", ExclusionReason.FUTURE_DATED_RECORD), ("dup", ExclusionReason.DUPLICATE_RECORD),
    }
    included = [row for row in output.history if row.state is CycleState.INCLUDED]
    assert [row.record_id for row in included] == ["ok1", "ok2", "ok3"]
    assert [row.interval_to_next_days for row in included] == [28, 28, None]
    assert output.data_quality.excluded_record_count == 5


def test_a_second_log_of_the_same_period_is_consolidated_and_said_so():
    output = analyse_cycles(request([
        record("c0", "2026-01-01", "2026-01-05"), record("c1", "2026-01-29", "2026-02-02"),
        record("c1b", "2026-01-31", "2026-02-04"),                     # overlaps c1: one period logged twice
        record("c2", "2026-02-26", "2026-03-02"), record("c3", "2026-03-26", "2026-03-30"),
        record("m", "2026-04-01", "2026-04-03"),                       # six days after c3, not overlapping: the same period again
    ], analysis_date="2026-05-01"))
    got = rows(output)
    assert got["c1"].state is CycleState.INCLUDED and got["c1"].recovered_from_overlap
    assert got["c1b"].state is CycleState.EXCLUDED and got["c1b"].exclusion_reason is ExclusionReason.OVERLAPPING_PERIOD
    assert got["m"].state is CycleState.MERGED_AS_SAME_PERIOD and got["m"].interval_to_next_days is None
    assert LimitationCode.OVERLAPPING_RECORDS_CONSOLIDATED in output.limitations


def test_a_gap_that_looks_like_an_unlogged_period_is_flagged_and_left_out_of_every_statistic():
    starts = [date(2026, 1, 1)]
    for gap in [28, 28, 28, 28, 56, 28, 28]:
        starts.append(starts[-1] + timedelta(days=gap))
    output = analyse_cycles(request([record(f"c{i}", day.isoformat(), (day + timedelta(days=4)).isoformat()) for i, day in enumerate(starts)], analysis_date="2026-12-01"))
    flagged = [row.record_id for row in output.history if row.interval_set_aside]
    assert flagged == ["c4"] and rows(output)["c4"].interval_to_next_days == 56
    assert output.data_quality.used_interval_count == 6 and output.data_quality.set_aside_interval_count == 1
    assert {w.label: (w.interval_count, w.maximum_days) for w in output.variability}["ALL"] == (6, 28)
    assert LimitationCode.PROBABLE_UNLOGGED_PERIOD_SET_ASIDE in output.limitations


def test_observations_are_counted_per_cycle_and_the_history_is_ordered_whatever_the_input_order():
    base = [record("b", "2026-02-01", "2026-02-05"), record("a", "2026-01-04", "2026-01-08"), record("c", "2026-03-01", "2026-03-05")]
    observation = {"id": "o1", "cycle_record_id": "a", "type": "SPOTTING", "observed_on": "2026-01-20", "source": "USER_ENTERED", "verification": "USER_CONFIRMED"}
    output = analyse_cycles(request(base, [observation]))
    assert [row.record_id for row in output.history] == ["a", "b", "c"]
    assert rows(output)["a"].linked_observation_count == 1 and rows(output)["b"].linked_observation_count == 0
    shuffled = analyse_cycles(request(base[::-1], [observation]))
    assert shuffled == output


def test_no_usable_history_is_an_explicit_state_not_an_empty_success():
    output = analyse_cycles(request([]))
    assert output.status is AnalyticsStatus.INSUFFICIENT_DATA and output.history == []
    assert LimitationCode.NO_USABLE_HISTORY in output.limitations
    assert all(trend.status is AnalyticsStatus.INSUFFICIENT_DATA for trend in output.trends)


# ---- REP-004, REP-035, REP-043: variability against a naive reference ---------------------------------------------------

def naive(values: list[int]) -> dict:
    centre = sorted(values)[len(values) // 2] if len(values) % 2 else (sorted(values)[len(values) // 2 - 1] + sorted(values)[len(values) // 2]) / 2
    deviations = sorted(abs(v - centre) for v in values)
    mid = len(deviations) // 2
    mad = deviations[mid] if len(deviations) % 2 else (deviations[mid - 1] + deviations[mid]) / 2
    avg = sum(values) / len(values)
    sd = sqrt(sum((v - avg) ** 2 for v in values) / (len(values) - 1))
    return {"median": centre, "mean": avg, "min": min(values), "max": max(values), "range": max(values) - min(values), "mad": mad, "sd": sd, "cv": sd / avg}


def test_variability_matches_a_naive_reference_for_every_window_over_random_histories():
    rng = random.Random(4)
    for _ in range(60):
        intervals = [rng.randint(21, 40) for _ in range(rng.randint(3, 30))]
        output = analyse_cycles(build_input(intervals))
        used = intervals
        for window, size in zip(output.variability, (6, 12, 24, None), strict=True):
            sample = used[-size:] if size else used
            assert window.interval_count == len(sample)
            if len(sample) < 2:
                assert window.median_days is None
                continue
            ref = naive(sample)
            assert (window.median_days, window.minimum_days, window.maximum_days, window.range_days) == (ref["median"], ref["min"], ref["max"], ref["range"])
            assert window.mad_days == pytest.approx(ref["mad"])
            assert window.mean_days == pytest.approx(ref["mean"])
            assert window.standard_deviation_days == pytest.approx(ref["sd"])
            assert window.coefficient_of_variation == pytest.approx(ref["cv"])


def test_the_windows_are_nested_and_a_steady_history_has_no_spread():
    output = analyse_cycles(build_input([28] * 30))
    counts = [window.interval_count for window in output.variability]
    assert counts == [6, 12, 24, 30]
    assert all(window.range_days == 0 and window.mad_days == 0 and window.coefficient_of_variation == 0 for window in output.variability)


def test_a_variability_flag_exists_only_when_a_rule_supplies_the_threshold():
    intervals = [28, 29, 27, 35, 28, 29]
    assert analyse_cycles(build_input(intervals)).variability_flag.status is FlagStatus.FLAG_INACTIVE
    def flag(window: int, limit: float, values: list[int] = intervals):
        body = build_input(values).model_dump(mode="json")
        body["variability_rule"] = {"window_cycles": window, "max_range_days": limit}
        return analyse_cycles(CycleAnalyticsInput.model_validate(body)).variability_flag
    wide = flag(6, 7)                                   # range of the last six is 8 (27 to 35)
    assert (wide.status, wide.observed_range_days, wide.exceeds_threshold) == (FlagStatus.EVALUATED, 8, True)
    assert flag(6, 8).exceeds_threshold is False          # exactly at the limit does not exceed it
    assert flag(3, 7).observed_range_days == 7            # the last three are 35, 28, 29 -> range 7, a rule's own window
    assert flag(7, 7).status is FlagStatus.INSUFFICIENT_DATA   # the window is not yet full: never a partial flag


# ---- REP-008, REP-034: trends -------------------------------------------------------------------------------------------

def theil_sen_naive(values: list[int]) -> float:
    slopes = sorted((values[j] - values[i]) / (j - i) for i in range(len(values)) for j in range(i + 1, len(values)))
    middle = len(slopes) // 2
    return slopes[middle] if len(slopes) % 2 else (slopes[middle - 1] + slopes[middle]) / 2


def test_a_clear_lengthening_and_shortening_are_found_with_the_hand_computed_slope_and_halves():
    rising = analyse_cycles(build_input([26, 27, 28, 29, 30, 31, 32, 33])).trends[0]
    assert rising.series is TrendSeries.CYCLE_LENGTH and rising.direction is TrendDirection.LENGTHENING
    assert rising.slope_days_per_cycle == 1.0 and rising.change_over_window_days == 7.0
    assert (rising.earlier_median_days, rising.later_median_days) == (27.5, 31.5)
    assert rising.p_value == pytest.approx(2 / 40320) and rising.sample_size == 8 and rising.alpha == 0.05
    falling = analyse_cycles(build_input([33, 32, 31, 30, 29, 28, 27, 26])).trends[0]
    assert falling.direction is TrendDirection.SHORTENING and falling.slope_days_per_cycle == -1.0


def test_no_trend_is_claimed_for_a_flat_or_noisy_history_or_a_short_one():
    assert analyse_cycles(build_input([28] * 10)).trends[0].direction is TrendDirection.NO_CLEAR_TREND
    assert analyse_cycles(build_input([28, 31, 27, 30, 28, 32, 27, 29, 31, 28])).trends[0].direction is TrendDirection.NO_CLEAR_TREND
    five = analyse_cycles(build_input([26, 27, 28, 29, 30])).trends[0]
    assert five.status is AnalyticsStatus.INSUFFICIENT_DATA and five.direction is None and five.p_value is None
    six = analyse_cycles(build_input([26, 27, 28, 29, 30, 31])).trends[0]
    assert six.status is AnalyticsStatus.GENERATED and six.direction is TrendDirection.LENGTHENING


def test_the_slope_matches_a_naive_theil_sen_and_only_the_last_twenty_four_cycles_count():
    rng = random.Random(6)
    for _ in range(40):
        intervals = [rng.randint(22, 38) for _ in range(rng.randint(6, 40))]
        trend = analyse_cycles(build_input(intervals)).trends[0]
        window = intervals[-24:]
        assert trend.sample_size == len(window)
        assert trend.slope_days_per_cycle == pytest.approx(theil_sen_naive(window))
        assert (trend.direction is not TrendDirection.NO_CLEAR_TREND) == (trend.p_value <= 0.05 and trend.slope_days_per_cycle != 0)


def test_period_length_has_its_own_trend_from_recorded_ends_only():
    records = []
    start = date(2026, 1, 1)
    for index, length in enumerate([3, 4, 4, 5, 5, 6, 6, 7]):
        records.append(record(f"c{index}", start.isoformat(), (start + timedelta(days=length - 1)).isoformat()))
        start += timedelta(days=28)
    period = analyse_cycles(request(records, analysis_date="2026-12-31")).trends[1]
    assert period.series is TrendSeries.PERIOD_LENGTH and period.direction is TrendDirection.LENGTHENING and period.sample_size == 8


# ---- REP-036: patterns ----------------------------------------------------------------------------------------------------

def patterns(intervals: list[int], **kwargs):
    return {item.kind: item for item in detect_patterns(build_input(intervals, **kwargs)).results}


def test_recurring_long_and_short_cycles_are_relative_to_her_own_usual_range_with_an_exact_floor():
    # nine 28-day cycles, so her scaled MAD is 0 and the floor of 3 days sets the band: 25 to 31 days
    base = [28] * 9
    at_edge = patterns(base + [31, 31, 31])[PatternKind.RECURRING_LONG_CYCLES]
    assert (at_edge.usual_range_low_days, at_edge.usual_range_high_days) == (25.0, 31.0)
    assert at_edge.status is PatternStatus.NOT_PRESENT and at_edge.occurrences == 0          # 31 is the edge, not beyond it
    beyond = patterns(base + [32, 32, 32])[PatternKind.RECURRING_LONG_CYCLES]
    assert beyond.status is PatternStatus.PRESENT and beyond.occurrences == 3
    assert patterns(base + [24, 24, 24])[PatternKind.RECURRING_SHORT_CYCLES].status is PatternStatus.PRESENT
    assert patterns(base + [25, 25, 25])[PatternKind.RECURRING_SHORT_CYCLES].status is PatternStatus.NOT_PRESENT


def test_two_occurrences_are_not_a_pattern_three_are_and_only_the_last_eight_cycles_count():
    base = [28] * 9
    assert patterns(base + [35, 28, 35])[PatternKind.RECURRING_LONG_CYCLES].status is PatternStatus.NOT_PRESENT
    three = patterns(base + [35, 35, 35])[PatternKind.RECURRING_LONG_CYCLES]
    assert three.status is PatternStatus.PRESENT and three.cycles_considered == 8
    old = patterns([35, 35, 35] + [28] * 10)[PatternKind.RECURRING_LONG_CYCLES]               # long cycles long ago
    assert old.status is PatternStatus.NOT_PRESENT and old.occurrences == 0


def test_a_pattern_cites_exactly_the_records_that_make_it_and_too_little_history_is_not_assessed():
    shown = patterns([28] * 9 + [35, 35, 35])[PatternKind.RECURRING_LONG_CYCLES]
    assert shown.evidence_record_ids == ["c009", "c010", "c011", "c012"][: len(shown.evidence_record_ids)]
    assert set(shown.evidence_record_ids) == {"c009", "c010", "c011", "c012"}
    short_history = patterns([28, 28, 28, 28, 35])
    assert short_history[PatternKind.RECURRING_LONG_CYCLES].status is PatternStatus.INSUFFICIENT_DATA
    assert patterns([28] * 6)[PatternKind.RECURRING_LONG_CYCLES].status is PatternStatus.NOT_PRESENT


def test_spotting_that_recurs_within_a_five_day_window_in_four_cycles_is_a_pattern_and_the_window_is_reported():
    intervals = [28] * 8
    days = [None, 13, 14, 15, 17, None, None, None, None]          # four of the last eight cycles: days 13 to 17 (a 5-day window)
    found = patterns(intervals, spotting_cycle_days=days)[PatternKind.RECURRING_SPOTTING_TIMING]
    assert found.status is PatternStatus.PRESENT and (found.cycle_day_from, found.cycle_day_to) == (13, 17)
    assert found.occurrences == 4 and found.evidence_record_ids == ["c001", "c002", "c003", "c004"]
    assert found.evidence_observation_ids == ["s001", "s002", "s003", "s004"]
    wider = patterns(intervals, spotting_cycle_days=[None, 13, 14, 15, 18, None, None, None, None])[PatternKind.RECURRING_SPOTTING_TIMING]
    assert wider.status is PatternStatus.NOT_PRESENT              # 13 to 18 does not fit in five days
    three = patterns(intervals, spotting_cycle_days=[None, 13, 14, 15, None, None, None, None, None])[PatternKind.RECURRING_SPOTTING_TIMING]
    assert three.status is PatternStatus.NOT_PRESENT and three.occurrences == 3


def test_spotting_inside_the_recorded_period_or_marked_absent_or_without_a_period_end_is_not_counted():
    inside = patterns([28] * 8, spotting_cycle_days=[3, 3, 3, 3, 3, 3, 3, 3, 3])[PatternKind.RECURRING_SPOTTING_TIMING]
    assert inside.status is PatternStatus.NOT_PRESENT and inside.occurrences == 0           # days 1 to 5 are the period
    body = build_input([28] * 8, spotting_cycle_days=[13, 13, 13, 13, 13, None, None, None, None]).model_dump(mode="json")
    for observation in body["observations"]:
        observation["value_code"] = "ABSENT"
    assert detect_patterns(CycleAnalyticsInput.model_validate(body)).results[2].status is PatternStatus.NOT_PRESENT
    body = build_input([28] * 8, spotting_cycle_days=[13, 13, 13, 13, 13, None, None, None, None]).model_dump(mode="json")
    for cycle in body["cycle_history"]:
        cycle.pop("period_end")
    output = detect_patterns(CycleAnalyticsInput.model_validate(body))
    assert output.results[2].status is PatternStatus.NOT_PRESENT and LimitationCode.PERIOD_END_MISSING in output.limitations


# ---- properties and the wording rule --------------------------------------------------------------------------------------

def test_the_output_is_deterministic_independent_of_input_order_and_serialises_identically():
    rng = random.Random(12)
    for _ in range(30):
        intervals = [rng.randint(22, 40) for _ in range(rng.randint(4, 20))]
        days = [rng.choice([None, None, rng.randint(8, 22)]) for _ in range(len(intervals) + 1)]
        body = build_input(intervals, spotting_cycle_days=days).model_dump(mode="json")
        first = analyse_cycles(CycleAnalyticsInput.model_validate(body))
        again = analyse_cycles(CycleAnalyticsInput.model_validate(body))
        assert first.model_dump_json() == again.model_dump_json()
        shuffled = dict(body, cycle_history=rng.sample(body["cycle_history"], len(body["cycle_history"])), observations=rng.sample(body["observations"], len(body["observations"])))
        assert analyse_cycles(CycleAnalyticsInput.model_validate(shuffled)) == first
        assert detect_patterns(CycleAnalyticsInput.model_validate(shuffled)) == detect_patterns(CycleAnalyticsInput.model_validate(body))
        json.loads(first.model_dump_json())


def test_no_code_in_any_output_vocabulary_is_a_diagnosis_a_condition_or_a_norm():
    from app.reproductive.analytics import contracts

    forbidden = ("IRREGULAR", "ABNORMAL", "NORMAL", "DISORDER", "SYNDROME", "PCOS", "DIAGNOS", "PATHOLOG", "HEALTHY", "UNHEALTHY", "MENOPAUS", "INFERTIL", "OLIGO", "AMENORR")
    names = []
    for enum in (contracts.CycleState, contracts.LimitationCode, contracts.FlagStatus, contracts.TrendDirection, contracts.PatternKind, contracts.PatternStatus, contracts.TrendSeries):
        names += [member.value for member in enum]
    assert not [name for name in names if any(word in name for word in forbidden)]
    assert mean([1]) == 1 and median([1]) == 1     # keeps the statistics imports honest for the reference code above


def test_an_ongoing_pregnancy_does_not_change_what_is_recorded_history_stays_complete():
    body = build_input([28, 29, 27, 30, 28, 29, 28]).model_dump(mode="json")
    plain = analyse_cycles(CycleAnalyticsInput.model_validate(body))
    body["context"] = {"ongoing_pregnancy": True}
    assert analyse_cycles(CycleAnalyticsInput.model_validate(body)) == plain


def test_unverified_records_are_used_and_the_output_says_so_rather_than_hiding_it():
    records = [record(f"c{i}", (date(2026, 1, 1) + timedelta(days=28 * i)).isoformat(), verification="UNVERIFIED") for i in range(5)]
    output = analyse_cycles(request(records, analysis_date="2026-06-30"))
    assert LimitationCode.UNVERIFIED_RECORDS_INCLUDED in output.limitations and output.data_quality.unverified_share == 1.0


def test_the_whole_history_is_described_not_only_the_last_two_years_of_cycles():
    output = analyse_cycles(build_input([28] * 60))
    assert output.data_quality.interval_count == 60 and output.variability[3].interval_count == 60
    assert len(output.history) == 61 and output.history[0].interval_to_next_days == 28


def test_a_record_whose_end_is_before_its_start_has_no_period_length_not_a_negative_one():
    output = analyse_cycles(request([record("ok1", "2026-01-01", "2026-01-05"), record("inverted", "2026-01-20", "2026-01-15"), record("ok2", "2026-01-29", "2026-02-02")], analysis_date="2026-03-01"))
    got = rows(output)
    assert got["inverted"].period_length_days is None and got["inverted"].state is CycleState.EXCLUDED
    assert all(row.period_length_days is None or row.period_length_days >= 1 for row in output.history)
    assert output.data_quality.period_length_recorded_count == 2


# ---- stage E: gaps found by mutation checks ------------------------------------------------------------------------------

def test_a_trend_whose_exact_p_value_is_exactly_alpha_is_clear():
    series = [33, 29, 29, 26, 26, 29, 26, 26]          # eight cycles; exact two-sided p = 252 / 5040 = 0.05 exactly
    trend = analyse_cycles(build_input(series)).trends[0]
    assert trend.p_value == 0.05 and trend.alpha == 0.05
    assert trend.direction is TrendDirection.SHORTENING


def test_the_consolidation_limitation_appears_for_a_recovered_overlap_alone_and_for_a_merged_record_alone():
    overlap = analyse_cycles(request([
        record("c0", "2026-01-01", "2026-01-05"), record("c1", "2026-01-29", "2026-02-02"), record("c1b", "2026-01-31", "2026-02-04"),
        record("c2", "2026-02-26", "2026-03-02"), record("c3", "2026-03-26", "2026-03-30"),
    ], analysis_date="2026-05-01"))
    assert LimitationCode.OVERLAPPING_RECORDS_CONSOLIDATED in overlap.limitations
    assert not any(row.state is CycleState.MERGED_AS_SAME_PERIOD for row in overlap.history)
    merged = analyse_cycles(request([
        record("c0", "2026-01-01", "2026-01-05"), record("c1", "2026-01-29", "2026-02-02"), record("c2", "2026-02-26", "2026-03-02"),
        record("m", "2026-03-04", "2026-03-05"),
    ], analysis_date="2026-05-01"))
    assert LimitationCode.OVERLAPPING_RECORDS_CONSOLIDATED in merged.limitations
    assert [row.state for row in merged.history][-1] is CycleState.MERGED_AS_SAME_PERIOD and not any(row.recovered_from_overlap for row in merged.history)


def spotting_on(days_by_cycle: dict[int, list[int]]) -> CycleAnalyticsInput:
    """Eight 28-day intervals (nine cycles, the last eight are examined) with spotting on the given cycle days."""

    body = build_input([28] * 8).model_dump(mode="json")
    starts = [date.fromisoformat(item["period_start"]) for item in body["cycle_history"]]
    for index, days in days_by_cycle.items():
        for number, cycle_day in enumerate(days):
            body["observations"].append({
                "id": f"s{index}-{number}", "type": "SPOTTING", "observed_on": (starts[index] + timedelta(days=cycle_day - 1)).isoformat(),
                "value_code": "PRESENT", "source": "USER_ENTERED", "verification": "USER_CONFIRMED",
            })
    return CycleAnalyticsInput.model_validate(body)


def test_spotting_on_the_day_the_next_period_starts_belongs_to_that_period_not_to_the_cycle_before():
    # day 29 of a 28-day cycle is the first day of the next period: it is a period day, never spotting between periods
    found = detect_patterns(spotting_on({1: [29], 2: [29], 3: [29], 4: [29], 5: [29]})).results[2]
    assert found.status is PatternStatus.NOT_PRESENT and found.occurrences == 0


def test_spotting_on_the_last_recorded_day_of_the_period_is_the_period_not_spotting_after_it():
    assert detect_patterns(spotting_on({1: [5], 2: [5], 3: [5], 4: [5], 5: [5]})).results[2].occurrences == 0
    found = detect_patterns(spotting_on({1: [6], 2: [6], 3: [6], 4: [6], 5: [6]})).results[2]          # the day after the period ends
    assert found.status is PatternStatus.PRESENT and (found.cycle_day_from, found.cycle_day_to) == (6, 10)


def test_when_two_windows_cover_the_same_number_of_cycles_the_earlier_one_is_reported():
    found = detect_patterns(spotting_on({1: [10, 20], 2: [10, 20], 3: [10, 20], 4: [10, 20], 5: [10, 20]})).results[2]
    assert found.status is PatternStatus.PRESENT and found.cycle_day_from == 10 and found.occurrences == 5
