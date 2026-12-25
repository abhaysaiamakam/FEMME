"""Boundary tests for the next-period engine, written against surviving mutants (M7.2 stage E). Synthetic values only."""

from datetime import timedelta

import pytest

from app.reproductive.contracts.inputs import ReproductiveIntelligenceInput
from app.reproductive.contracts.outputs import AbstentionReason
from app.reproductive.evidence.assessment import assess_reproductive_evidence
from app.reproductive.prediction.engine import analyse
from app.reproductive.prediction.features import (
    DUPLICATE_START_GAP_DAYS,
    STALE_HISTORY_DAYS,
    extract_features,
)
from tests.reproductive.builders import payload

STEADY = [28, 29, 27, 30, 28, 29, 28, 27, 29, 28]


def test_the_latest_period_may_be_exactly_a_year_old_and_no_older():
    assert STALE_HISTORY_DAYS == 365
    assert AbstentionReason.STALE_HISTORY not in analyse(payload(STEADY, elapsed=365)).abstention_reasons
    assert analyse(payload(STEADY, elapsed=366)).abstention_reasons == [AbstentionReason.STALE_HISTORY]


@pytest.mark.parametrize("gap, merged", [(DUPLICATE_START_GAP_DAYS, True), (DUPLICATE_START_GAP_DAYS + 1, False), (DUPLICATE_START_GAP_DAYS - 1, True)])
def test_a_start_within_a_week_of_the_previous_one_is_the_same_period_logged_again(gap, merged):
    body = payload([28, 28, 28, 28, 28], elapsed=10).model_dump(mode="json")
    last = body["cycle_history"][-1]
    start = last["period_start"]
    extra_start = (type(payload([28], elapsed=1).analysis_date).fromisoformat(start) + timedelta(days=gap)).isoformat()
    body["cycle_history"].append({"id": "extra", "period_start": extra_start, "source": "USER_ENTERED", "verification": "USER_CONFIRMED"})
    model = ReproductiveIntelligenceInput.model_validate(body)
    features = extract_features(model, assess_reproductive_evidence(model))
    assert ("extra" in features.merged_record_ids) is merged
    assert (len(features.accepted_cycles) == 6) is merged


# ---- next-period features: the missed-log and drift rules, exactly at their limits (TD-77) ----------------------------

from datetime import date
from random import Random

from app.reproductive.contracts.outputs import AnalysisStatus, ContextFlag
from app.reproductive.prediction.calibration import conformal_band
from app.reproductive.prediction.features import IntervalPoint, detect_set_aside
from app.reproductive.prediction.fusion import fused_rolling


def points(days: list[int]) -> list[IntervalPoint]:
    return [IntervalPoint(days=value, from_record_id=f"a{i}", to_record_id=f"b{i}") for i, value in enumerate(days)]


def test_a_missed_log_needs_at_least_four_intervals_and_exactly_four_is_enough():
    assert [p.days for p in detect_set_aside(points([28, 28, 28, 56]))] == [56]
    assert detect_set_aside(points([28, 28, 56])) == []


def test_the_other_intervals_must_be_tight_and_exactly_as_tight_as_the_limit_still_counts():
    # kept intervals 22, 22, 25, 28, 28: median 25, MAD 3, relative MAD 0.12 exactly (the limit)
    assert [p.days for p in detect_set_aside(points([22, 22, 25, 28, 28, 50]))] == [50]
    # kept 21, 21, 24, 27, 27: median 24, MAD 3, relative MAD 0.125: too loose, so nothing is set aside
    assert detect_set_aside(points([21, 21, 24, 27, 27, 50])) == []


def test_an_interval_at_either_edge_of_the_double_length_window_is_a_candidate_and_one_beyond_is_not():
    base = [28, 28, 28, 28]            # median 28: window 49.0 to 65.8 days
    assert [p.days for p in detect_set_aside(points(base + [49]))] == [49]
    assert [p.days for p in detect_set_aside(points(base + [65]))] == [65]
    assert detect_set_aside(points(base + [48])) == []
    assert detect_set_aside(points(base + [66])) == []


def drift(intervals: list[int]):
    model = payload(intervals, elapsed=5)
    return extract_features(model, assess_reproductive_evidence(model))


def test_drift_is_judged_from_six_intervals_up_and_not_from_five():
    steady_rise = [28, 29, 30, 31, 32, 33]           # slope 1 a cycle over a window of six: 5 days in total, noise 2.2
    assert drift(steady_rise).drift_detected is True
    assert drift(steady_rise).drift_slope_days_per_cycle == pytest.approx(1.0)
    assert drift(steady_rise[:5]).drift_detected is False and drift(steady_rise[:5]).drift_slope_days_per_cycle is None


def test_drift_needs_the_total_change_to_clear_both_the_minimum_and_twice_the_noise():
    slow = drift([28, 28, 29, 29, 30, 30])           # slope 0.5: 2.5 days over the window is below the 3-day minimum
    assert slow.drift_detected is False and 0.4 < slow.drift_slope_days_per_cycle < 0.7
    noisy = drift([28, 36, 29, 37, 30, 38])          # a slope exists, but the noise is far larger than the change
    assert noisy.drift_detected is False
    assert drift([28, 29, 30, 31, 32, 33, 34, 35, 36, 37]).drift_detected is True     # ten intervals, the whole window


# ---- overlapping and doubled logs (TD-77) --------------------------------------------------------------------------

def record(identifier: str, start: date, days: int = 4) -> dict:
    return {"id": identifier, "period_start": start.isoformat(), "period_end": (start + timedelta(days=days)).isoformat(),
            "source": "USER_ENTERED", "verification": "USER_CONFIRMED"}


def with_extra(extra: list[dict], intervals=(28, 28, 28, 28, 28, 28)) -> ReproductiveIntelligenceInput:
    body = payload(list(intervals), elapsed=10).model_dump(mode="json")
    body["cycle_history"] += extra
    return ReproductiveIntelligenceInput.model_validate(body)


def start_of(model: ReproductiveIntelligenceInput, identifier: str) -> date:
    return next(r.period_start for r in model.cycle_history if r.id == identifier)


def recovered(model: ReproductiveIntelligenceInput) -> list[str]:
    from app.reproductive.prediction.features import consolidate_overlapping_duplicates

    return consolidate_overlapping_duplicates(model, assess_reproductive_evidence(model))


def test_two_overlapping_logs_of_one_period_give_back_the_earliest_and_only_that_one():
    first = start_of(with_extra([]), "c003")
    model = with_extra([record("dup", first + timedelta(days=2))])
    assert recovered(model) == ["c003"]
    features = extract_features(model, assess_reproductive_evidence(model))
    assert list(features.recovered_record_ids) == ["c003"] and len(features.accepted_cycles) == 7


def test_a_record_whose_id_appears_twice_is_never_recovered():
    first = start_of(with_extra([]), "c003")
    model = with_extra([record("c003", first + timedelta(days=2))])
    assert recovered(model) == []


@pytest.mark.parametrize("gap, expected", [(7, ["c003"]), (8, ["c003", "late"])])
def test_a_later_overlapping_log_is_the_same_period_up_to_seven_days_after_the_first_and_a_new_one_after_that(gap, expected):
    first = start_of(with_extra([]), "c003")
    # c003 runs ten days here so that a log starting up to a week later still overlaps it
    body = with_extra([]).model_dump(mode="json")
    for item in body["cycle_history"]:
        if item["id"] == "c003":
            item["period_end"] = (first + timedelta(days=9)).isoformat()
    body["cycle_history"].append(record("late", first + timedelta(days=gap)))
    model = ReproductiveIntelligenceInput.model_validate(body)
    assert recovered(model) == expected


@pytest.mark.parametrize("gap, expected", [(7, []), (8, ["x"])])
def test_an_overlapping_pair_next_to_an_accepted_period_is_already_represented_within_a_week_and_new_beyond_it(gap, expected):
    anchor = start_of(with_extra([]), "c002")
    model = with_extra([record("x", anchor + timedelta(days=gap)), record("y", anchor + timedelta(days=gap + 2))])
    assert recovered(model) == expected


def test_the_limitation_counts_recovered_and_merged_records_together():
    base = start_of(with_extra([]), "c001")
    model = with_extra([record("dupA", start_of(with_extra([]), "c003") + timedelta(days=2)), record("merged", base + timedelta(days=6), days=1)])
    output = analyse(model)
    assert ContextFlag.OVERLAPPING_RECORDS_CONSOLIDATED in output.context_flags
    assert any(text.startswith("2 period record(s)") for text in output.limitations)


# ---- calibration, the overdue branch and the spread rule, worked on literal histories (TD-77) ----------------------

def hits_recomputed(intervals: list[int]) -> tuple[int, int]:
    model = payload(intervals, elapsed=3)
    series = extract_features(model, assess_reproductive_evidence(model)).used_days
    rolling = fused_rolling(series)
    hits = trials = 0
    for position in range(1, len(rolling)):
        band = conformal_band([p.residual for p in rolling[:position]], 0.8)
        if band.widened:
            continue
        trials += 1
        actual, centre = rolling[position].actual, rolling[position].forecast
        if centre + band.lower_offset <= actual <= centre + band.upper_offset:
            hits += 1
    return hits, trials


def test_the_reported_interval_hits_match_an_independent_count_including_values_on_the_edge_of_a_band():
    rng = Random(175)
    compared = 0
    for _ in range(120):
        intervals = [rng.randint(24, 34) for _ in range(rng.randint(10, 16))]
        output = analyse(payload(intervals, elapsed=3))
        if output.backtest is None:
            continue
        assert (output.backtest.interval_hits, output.backtest.interval_trials) == hits_recomputed(intervals)
        compared += 1
    assert compared >= 100


def overdue(intervals: list[int], elapsed: int):
    return analyse(payload(intervals, elapsed=elapsed))


def test_the_period_is_overdue_from_the_day_the_central_estimate_is_reached_and_not_the_day_before():
    alternating = [28, 29] * 6                       # central estimate 28.5 days
    assert ContextFlag.PERIOD_OVERDUE not in overdue(alternating, 27).context_flags
    assert ContextFlag.PERIOD_OVERDUE in overdue(alternating, 28).context_flags
    steady = [28] * 12                               # central estimate 28.0 days: overdue only once today is past it
    assert ContextFlag.PERIOD_OVERDUE not in overdue(steady, 27).context_flags
    assert ContextFlag.PERIOD_OVERDUE in overdue(steady, 28).context_flags


def test_an_overdue_estimate_is_always_after_today():
    for elapsed in (28, 29, 31, 35, 40):
        output = overdue([26, 26, 29, 29, 26, 27, 26, 30, 29, 26, 35], elapsed)
        if output.status is AnalysisStatus.GENERATED:
            today = payload([28], elapsed=elapsed).analysis_date
            assert all(p.predicted_date > today for p in output.predictions)
            assert all(band.lower > today for p in output.predictions for band in p.intervals)


def test_exactly_nine_rolling_residuals_are_trusted_for_the_band():
    history = [29, 26, 30, 34, 24, 25, 32, 25, 29, 33, 24, 32]          # twelve intervals: nine rolling residuals
    output = analyse(payload(history, elapsed=3))
    assert output.backtest.points == 9
    # the 80% band comes from her rolling residuals (a leave-one-out basis would give 2027-01-05 to 2027-01-15 here)
    band = output.predictions[0].intervals[0]
    assert (band.lower.isoformat(), band.upper.isoformat()) == ("2027-01-04", "2027-01-16")


def test_an_overdue_estimate_is_flagged_small_sample_only_below_nine_residuals():
    twelve = overdue([26, 26, 29, 29, 26, 27, 26, 30, 29, 26, 35, 27], 31)               # nine rolling residuals
    eight_intervals = overdue([26, 26, 29, 29, 26, 27, 26, 30], 31)                       # eight leave-one-out residuals
    assert ContextFlag.PERIOD_OVERDUE in twelve.context_flags and ContextFlag.SMALL_SAMPLE_WIDENED not in twelve.context_flags
    assert ContextFlag.PERIOD_OVERDUE in eight_intervals.context_flags and ContextFlag.SMALL_SAMPLE_WIDENED in eight_intervals.context_flags


def test_an_estimate_as_wide_as_her_typical_cycle_is_withheld_and_one_day_narrower_is_not():
    for history in ([48, 42, 21, 27, 27], [42, 50, 36, 29, 49, 21, 32, 30, 25], [45, 36, 38, 43, 22]):
        output = analyse(payload(history, elapsed=3))
        assert output.abstention_reasons == [AbstentionReason.SPREAD_TOO_WIDE], history
    narrower = analyse(payload([27, 30, 45, 47, 27, 28, 35, 28], elapsed=3))
    assert narrower.status is AnalysisStatus.GENERATED


def test_the_period_is_overdue_exactly_when_today_reaches_a_central_estimate_that_falls_on_a_half_day():
    history = [33, 27, 30, 32, 26, 25, 32]            # her fused central estimate is exactly 28.5 days
    assert ContextFlag.PERIOD_OVERDUE not in overdue(history, 27).context_flags
    assert ContextFlag.PERIOD_OVERDUE in overdue(history, 28).context_flags      # 28.5 <= 28 + 0.5: the tie counts
    assert ContextFlag.PERIOD_OVERDUE in overdue(history, 29).context_flags
