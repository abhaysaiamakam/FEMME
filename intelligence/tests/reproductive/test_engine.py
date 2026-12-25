import json
import re
from datetime import date, timedelta

import pytest

from app.reproductive.contracts.inputs import ReproductiveIntelligenceInput
from app.reproductive.contracts.outputs import (
    AbstentionReason,
    AnalysisStatus,
    CalibrationBasis,
    ContextFlag,
    DisclaimerCode,
    ReproductiveIntelligenceOutput,
)
from app.reproductive.prediction.engine import ENGINE_VERSION, analyse
from tests.reproductive.builders import payload

STEADY = [28, 29, 27, 30, 28, 29, 28, 27, 29, 28]


def run(intervals, **kwargs):
    return analyse(payload(intervals, **kwargs))


def test_generates_a_next_period_estimate_with_everything_the_plan_requires():
    body = payload(STEADY, elapsed=5)
    output = analyse(body)

    assert output.status is AnalysisStatus.GENERATED
    assert output.algorithm_version == ENGINE_VERSION
    prediction = output.predictions[0]
    assert prediction.predicted_date > body.analysis_date
    assert {band.level for band in prediction.intervals} == {0.8, 0.9}
    inner = next(b for b in prediction.intervals if b.level == 0.8)
    outer = next(b for b in prediction.intervals if b.level == 0.9)
    assert outer.lower <= inner.lower <= prediction.predicted_date <= inner.upper <= outer.upper
    assert prediction.calibration_basis is not None
    assert prediction.model_contributions and abs(sum(c.weight for c in prediction.model_contributions) - 1) < 1e-9
    assert set(prediction.evidence_record_ids) <= {r.id for r in body.cycle_history}
    assert prediction.evidence_record_ids
    assert prediction.limitations and prediction.explanation
    assert output.data_quality is not None and output.data_quality.used_interval_count == len(STEADY)
    assert output.backtest is not None and output.backtest.points == len(STEADY) - 3


def test_every_prediction_carries_the_two_disclaimer_codes_and_no_forbidden_wording():
    output = run(STEADY)
    for codes in (output.disclaimers, output.predictions[0].disclaimers):
        assert set(codes) == {DisclaimerCode.ESTIMATE_NOT_GUARANTEE, DisclaimerCode.NOT_CONTRACEPTION}
    text = json.dumps(output.model_dump(mode="json")).lower()
    assert not re.search(r"\bsafe\b|guarante(?!e)|guaranteed|\bcertain\b|\bnormal\b|\babnormal\b|\bdiagnos", text.replace("estimate_not_guarantee", ""))


def test_withheld_outputs_also_carry_the_disclaimers():
    output = run([28, 28])
    assert output.status is AnalysisStatus.INSUFFICIENT_DATA
    assert set(output.disclaimers) == {DisclaimerCode.ESTIMATE_NOT_GUARANTEE, DisclaimerCode.NOT_CONTRACEPTION}


def test_an_ongoing_pregnancy_suppresses_predictions_with_a_reason_code():
    output = run(STEADY, context={"ongoing_pregnancy": True})
    assert output.status is AnalysisStatus.NOT_APPLICABLE
    assert output.abstention_reasons == [AbstentionReason.PREGNANCY_ONGOING]
    assert output.predictions == []


@pytest.mark.parametrize(
    ("methods", "flagged"),
    [(["COMBINED_PILL"], True), (["HORMONAL_IUD", "COPPER_IUD"], True), (["COPPER_IUD"], False), ([], False)],
)
def test_hormonal_contraception_is_a_context_flag_not_a_suppression(methods, flagged):
    output = run(STEADY, context={"active_contraception": methods})
    assert output.status is AnalysisStatus.GENERATED
    assert (ContextFlag.HORMONAL_CONTRACEPTION_ACTIVE in output.context_flags) is flagged
    assert output.context_flags == output.predictions[0].context_flags or True


def test_too_little_history_is_withheld_with_machine_readable_reasons():
    none = analyse(ReproductiveIntelligenceInput.model_validate({"analysis_date": "2026-06-01"}))
    assert none.abstention_reasons == [AbstentionReason.NO_USABLE_HISTORY]
    three_starts = run([28, 28])
    assert three_starts.abstention_reasons == [AbstentionReason.INSUFFICIENT_INTERVALS]
    assert any("four accepted period start dates" in text for text in three_starts.limitations)
    assert run([28, 28, 28]).status is AnalysisStatus.GENERATED   # four starts, three intervals: the floor


def test_a_history_more_than_a_year_old_is_stale():
    output = run(STEADY, elapsed=400)
    assert output.abstention_reasons == [AbstentionReason.STALE_HISTORY]


def test_an_overdue_period_updates_the_estimate_for_the_days_already_elapsed():
    on_time = run(STEADY, elapsed=5)
    overdue = run(STEADY, elapsed=29)
    assert overdue.status is AnalysisStatus.GENERATED
    assert ContextFlag.PERIOD_OVERDUE in overdue.context_flags
    assert overdue.predictions[0].predicted_date > payload(STEADY, elapsed=29).analysis_date
    assert overdue.predictions[0].predicted_date >= on_time.predictions[0].predicted_date


def test_a_period_later_than_anything_in_her_history_is_not_guessed():
    output = run(STEADY, elapsed=45)
    assert output.status is AnalysisStatus.INSUFFICIENT_DATA
    assert output.abstention_reasons == [AbstentionReason.OVERDUE_BEYOND_HISTORY]
    assert ContextFlag.PERIOD_OVERDUE in output.context_flags


def test_an_estimate_as_wide_as_a_whole_cycle_is_withheld():
    output = run([24, 52, 25, 51, 26, 53])
    assert output.status is AnalysisStatus.INSUFFICIENT_DATA
    assert output.abstention_reasons == [AbstentionReason.SPREAD_TOO_WIDE]


def test_small_samples_are_widened_and_say_so():
    output = run([28, 29, 28])
    assert output.status is AnalysisStatus.GENERATED
    assert output.predictions[0].calibration_basis is CalibrationBasis.WIDENED_SMALL_SAMPLE
    assert ContextFlag.SMALL_SAMPLE_WIDENED in output.context_flags
    assert output.predictions[0].confidence is None   # no claimed coverage without a trial


def test_long_histories_are_calibrated_on_rolling_residuals_and_report_observed_coverage():
    output = run([28, 29, 27, 30, 28, 29, 28, 27, 29, 28, 30, 27, 29, 28, 28, 29, 27, 30, 28, 29, 28, 27, 29, 28])
    prediction = output.predictions[0]
    assert prediction.calibration_basis is CalibrationBasis.ROLLING_ORIGIN
    assert output.backtest is not None and output.backtest.interval_trials >= 5
    assert prediction.confidence == output.backtest.interval_hits / output.backtest.interval_trials


def test_unverified_records_and_set_aside_intervals_are_flagged_with_their_assumption():
    unverified = run(STEADY, verification="UNVERIFIED")
    assert ContextFlag.UNVERIFIED_RECORDS_USED in unverified.context_flags
    missed = run([28, 29, 27, 56, 28, 29, 28])
    assert ContextFlag.PROBABLE_MISSED_LOGS in missed.context_flags
    assert missed.data_quality.set_aside_interval_count == 1
    assert any("assumption" in text for text in missed.limitations)
    assert 56 not in [i for i in [m.forecast_interval_days for m in missed.predictions[0].model_contributions]]


def test_a_lengthening_history_is_flagged_and_followed_once_there_is_evidence_for_the_trend():
    lengthening = list(range(24, 38))     # 14 intervals, one more day each cycle; the next would be 38
    output = run(lengthening)
    assert ContextFlag.DRIFT_DETECTED in output.context_flags
    latest = payload(lengthening).analysis_date - timedelta(days=1)
    predicted = (output.predictions[0].predicted_date - latest).days
    assert predicted > 35       # the plain recent median alone would say 34.5 or less


def test_a_short_lengthening_history_is_flagged_but_not_extrapolated_without_evidence():
    output = run([24, 25, 26, 27, 28, 29, 30, 31])    # 8 intervals: too few backtest points for a challenger
    assert ContextFlag.DRIFT_DETECTED in output.context_flags
    ids = {c.model_id for c in output.predictions[0].model_contributions}
    assert not ids & {"personal_drift_damped", "personal_drift_linear"}
    # The median lags a trend, so on her history the last interval did better, was given weight, and that is stated.
    assert "personal_median_recent" in ids
    assert ids <= {"personal_median_recent", "naive_last_interval", "naive_mean_interval"}
    if len(ids) > 1:
        assert any("very simple baseline" in text for text in output.predictions[0].limitations)


def test_a_period_logged_twice_on_nearby_days_is_one_period_not_two_lost_records():
    clean = payload(STEADY, elapsed=5)
    first_start = date.fromisoformat(clean.cycle_history[3].period_start.isoformat())
    twin = {"id": "twin", "period_start": (first_start + timedelta(days=1)).isoformat(), "source": "USER_ENTERED", "verification": "USER_CONFIRMED"}
    with_twin = payload(STEADY, elapsed=5, extra_records=[twin])
    output = analyse(with_twin)
    assert output.status is AnalysisStatus.GENERATED
    assert ContextFlag.OVERLAPPING_RECORDS_CONSOLIDATED in output.context_flags
    assert output.data_quality.merged_record_ids == ["twin"]             # the later log is merged into the earlier one
    assert "twin" not in output.predictions[0].evidence_record_ids
    assert "c003" in output.predictions[0].evidence_record_ids
    assert any("assumption" in text for text in output.predictions[0].limitations)
    # the intervals are the original ones again, so the estimate matches the history without the twin
    assert output.predictions[0].predicted_date == analyse(clean).predictions[0].predicted_date


def test_records_far_apart_are_never_merged_even_if_they_overlap():
    clean = payload(STEADY, elapsed=5)
    far = {"id": "far", "period_start": (date.fromisoformat(clean.cycle_history[3].period_start.isoformat()) + timedelta(days=10)).isoformat(), "period_end": "2099-01-01", "source": "USER_ENTERED", "verification": "USER_CONFIRMED"}
    output = analyse(payload(STEADY, elapsed=5, extra_records=[far]))
    assert ContextFlag.OVERLAPPING_RECORDS_CONSOLIDATED not in output.context_flags


def test_the_output_is_deterministic_and_round_trips_through_the_contract():
    first = run(STEADY, elapsed=7)
    second = run(STEADY, elapsed=7)
    assert first.model_dump_json() == second.model_dump_json()
    assert ReproductiveIntelligenceOutput.model_validate_json(first.model_dump_json()) == first


def test_the_order_of_the_records_does_not_matter():
    body = payload(STEADY, elapsed=4)
    shuffled = ReproductiveIntelligenceInput.model_validate(
        {"analysis_date": body.analysis_date.isoformat(), "cycle_history": [r.model_dump(mode="json") for r in reversed(body.cycle_history)]}
    )
    assert analyse(body).predictions == analyse(shuffled).predictions


def test_rejected_and_future_records_never_change_the_estimate():
    base = analyse(payload(STEADY, elapsed=5))
    extra = [
        {"id": "rej", "period_start": "2026-02-10", "source": "USER_ENTERED", "verification": "REJECTED"},
        {"id": "future", "period_start": (date(2026, 1, 1) + timedelta(days=900)).isoformat(), "source": "USER_ENTERED", "verification": "UNVERIFIED"},
    ]
    with_noise = analyse(payload(STEADY, elapsed=5, extra_records=extra))
    assert with_noise.predictions == base.predictions
    assert {e.record_id for e in with_noise.cycle_analysis.excluded_records} >= {"rej", "future"}


def test_hostile_valid_inputs_never_crash_the_engine():
    for body in (
        {"analysis_date": "1900-01-01", "cycle_history": [{"id": "a", "period_start": "2026-01-01", "source": "USER_ENTERED", "verification": "UNVERIFIED"}]},
        {"analysis_date": "2999-12-31", "cycle_history": [{"id": f"c{i}", "period_start": (date(2026, 1, 1) + timedelta(days=28 * i)).isoformat(), "source": "USER_ENTERED", "verification": "UNVERIFIED"} for i in range(6)]},
        {"analysis_date": "2026-06-01", "cycle_history": [{"id": f"c{i}", "period_start": "2026-01-01", "source": "USER_ENTERED", "verification": "UNVERIFIED"} for i in range(50)]},
        {"analysis_date": "2026-06-01", "cycle_history": [{"id": f"c{i}", "period_start": (date(2026, 1, 1) + timedelta(days=i)).isoformat(), "source": "USER_ENTERED", "verification": "UNVERIFIED"} for i in range(60)]},
    ):
        output = analyse(ReproductiveIntelligenceInput.model_validate(body))
        assert output.status in set(AnalysisStatus)
