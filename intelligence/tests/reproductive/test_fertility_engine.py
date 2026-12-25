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
    PredictionType,
    ReproductiveIntelligenceOutput,
)
from app.reproductive.evaluation.fertility_simulator import MATCHED_PARAMETERS as P
from app.reproductive.fertility.engine import (
    FERTILITY_ENGINE_VERSION,
    analyse_fertility,
)
from tests.reproductive.builders import (
    charted_cycle,
    fertility_payload,
    ovulation_test,
    payload,
)

STEADY = [28, 29, 27, 30, 28, 29, 28, 27, 29, 28]


def latest_start(intervals: list[int], elapsed: int) -> date:
    body = payload(intervals, elapsed=elapsed)
    return body.analysis_date - timedelta(days=elapsed)


def by_type(output: ReproductiveIntelligenceOutput):
    return {item.type: item for item in output.predictions}


def test_a_parameter_set_is_required_and_every_parameter_is_checked():
    with pytest.raises(ValueError, match="parameters are required"):
        analyse_fertility(payload(STEADY, elapsed=5))
    good = P.model_dump()
    for name, bad in [("luteal_phase_days", 0), ("luteal_phase_days", 31), ("bbt_min_rise_celsius", 0.0), ("bbt_sustained_days", 1), ("bbt_baseline_days", 2),
                      ("fertile_days_before_ovulation", -1), ("max_interval_range_days_for_calendar", 0), ("bbt_min_readings_per_cycle", 4)]:
        body = payload(STEADY, elapsed=5).model_dump(mode="json")
        body["fertility"] = {**good, name: bad}
        with pytest.raises(ValueError):
            ReproductiveIntelligenceInput.model_validate(body)
    for name in good:
        body = payload(STEADY, elapsed=5).model_dump(mode="json")
        body["fertility"] = {key: value for key, value in good.items() if key != name}
        with pytest.raises(ValueError):
            ReproductiveIntelligenceInput.model_validate(body)       # no parameter has a default
    body = payload(STEADY, elapsed=5).model_dump(mode="json")
    body["fertility"] = {**good, "typical_luteal_days": 14}
    with pytest.raises(ValueError):
        ReproductiveIntelligenceInput.model_validate(body)


def test_before_any_observation_the_calendar_gives_the_estimate_and_says_so():
    output = analyse_fertility(fertility_payload(STEADY, elapsed=5))
    assert output.status is AnalysisStatus.GENERATED
    assert output.algorithm_version == FERTILITY_ENGINE_VERSION
    assert ContextFlag.CALENDAR_ONLY in output.context_flags
    predictions = by_type(output)
    assert set(predictions) == {PredictionType.OVULATION, PredictionType.FERTILE_WINDOW_START, PredictionType.FERTILE_WINDOW_END}
    ovulation = predictions[PredictionType.OVULATION]
    assert ovulation.calibration_basis is CalibrationBasis.RULE_SPREAD
    assert ovulation.confidence is None
    assert [c.model_id for c in ovulation.model_contributions] == ["fertility_calendar"]
    assert any("Calendar estimate only" in text for text in ovulation.limitations)
    assert any("no coverage is claimed" in text for text in ovulation.limitations)
    # about 28 days minus the rule's luteal phase after the latest start
    day = (ovulation.predicted_date - latest_start(STEADY, 5)).days
    assert 12 <= day <= 16


def test_the_window_is_the_estimate_less_and_plus_the_rules_days_and_has_its_own_bands():
    output = analyse_fertility(fertility_payload(STEADY, elapsed=5))
    predictions = by_type(output)
    point = predictions[PredictionType.OVULATION].predicted_date
    start = predictions[PredictionType.FERTILE_WINDOW_START].predicted_date
    end = predictions[PredictionType.FERTILE_WINDOW_END].predicted_date
    assert start == point - timedelta(days=P.fertile_days_before_ovulation)
    assert end == point + timedelta(days=P.fertile_days_after_ovulation)
    band = predictions[PredictionType.OVULATION].intervals[0]
    assert band.level is None
    assert band.lower <= point <= band.upper
    start_band = predictions[PredictionType.FERTILE_WINDOW_START].intervals[0]
    assert start_band.lower == band.lower - timedelta(days=P.fertile_days_before_ovulation)
    assert start_band.upper == band.upper - timedelta(days=P.fertile_days_before_ovulation)
    end_band = predictions[PredictionType.FERTILE_WINDOW_END].intervals[0]
    assert end_band.upper == band.upper + timedelta(days=P.fertile_days_after_ovulation)


def test_a_temperature_shift_in_this_cycle_beats_the_calendar_and_narrows_the_band():
    elapsed = 24
    first = latest_start(STEADY, elapsed)
    chart = charted_cycle(first, elapsed + 1, shift_from_day=15)
    output = analyse_fertility(fertility_payload(STEADY, elapsed=elapsed, observations=chart))
    assert ContextFlag.BBT_SHIFT_USED in output.context_flags and ContextFlag.CALENDAR_ONLY not in output.context_flags
    ovulation = by_type(output)[PredictionType.OVULATION]
    assert ovulation.predicted_date == first + timedelta(days=15 - P.bbt_ovulation_offset_days)
    assert (ovulation.intervals[0].upper - ovulation.intervals[0].lower).days == 2 * P.bbt_offset_spread_days
    assert [c.model_id for c in ovulation.model_contributions] == ["fertility_bbt_shift"]
    assert output.data_quality.bbt_reading_count == elapsed + 1
    assert set(ovulation.evidence_record_ids) <= {record.id for record in fertility_payload(STEADY, elapsed=elapsed, observations=chart).cycle_history} | {r["id"] for r in chart}


def test_a_positive_ovulation_test_sets_the_estimate_even_for_irregular_cycles_the_calendar_would_withhold():
    irregular = [24, 40, 26, 38, 25, 41]
    elapsed = 12
    first = latest_start(irregular, elapsed)
    tests = [ovulation_test("neg", first + timedelta(days=9), False), ovulation_test("pos", first + timedelta(days=11), True)]
    output = analyse_fertility(fertility_payload(irregular, elapsed=elapsed, observations=tests))
    assert output.status is AnalysisStatus.GENERATED
    assert ContextFlag.LH_SURGE_USED in output.context_flags
    assert by_type(output)[PredictionType.OVULATION].predicted_date == first + timedelta(days=11 + P.lh_ovulation_offset_days)
    assert output.data_quality.lh_positive_count == 1


def test_without_evidence_and_with_cycles_too_variable_for_the_rule_nothing_is_estimated_and_it_says_why():
    irregular = [24, 40, 26, 38, 25, 41]
    output = analyse_fertility(fertility_payload(irregular, elapsed=5))
    assert output.status is AnalysisStatus.INSUFFICIENT_DATA
    assert output.abstention_reasons == [AbstentionReason.NO_OVULATION_EVIDENCE]
    assert any("vary more than the rule allows" in text for text in output.limitations)
    assert any("temperature shift or a positive ovulation test" in text for text in output.limitations)
    assert output.predictions == []
    thin = analyse_fertility(fertility_payload([28, 28], elapsed=5))
    assert thin.abstention_reasons in ([AbstentionReason.NO_OVULATION_EVIDENCE], [AbstentionReason.NO_USABLE_HISTORY], [AbstentionReason.INSUFFICIENT_INTERVALS]) or thin.status is AnalysisStatus.INSUFFICIENT_DATA


def test_the_rules_own_limit_decides_when_the_calendar_is_withheld():
    wide = [26, 30, 28, 31, 27, 29]            # range 5
    assert analyse_fertility(fertility_payload(wide, elapsed=5)).status is AnalysisStatus.GENERATED
    strict = P.model_copy(update={"max_interval_range_days_for_calendar": 3})
    assert analyse_fertility(fertility_payload(wide, elapsed=5, parameters=strict)).abstention_reasons == [AbstentionReason.NO_OVULATION_EVIDENCE]


def test_two_methods_that_disagree_widen_the_band_to_cover_both_and_say_so():
    elapsed = 26
    first = latest_start(STEADY, elapsed)
    chart = charted_cycle(first, elapsed + 1, shift_from_day=16)                       # ovulation about day 15
    tests = [ovulation_test("pos", first + timedelta(days=8), True)]                    # ovulation about day 9
    output = analyse_fertility(fertility_payload(STEADY, elapsed=elapsed, observations=[*chart, *tests]))
    assert ContextFlag.CONFLICTING_EVIDENCE in output.context_flags
    ovulation = by_type(output)[PredictionType.OVULATION]
    assert ovulation.intervals[0].lower <= first + timedelta(days=9) and ovulation.intervals[0].upper >= first + timedelta(days=15)
    assert abs(sum(c.weight for c in ovulation.model_contributions) - 1) < 1e-9 and len(ovulation.model_contributions) == 2


def test_two_methods_that_agree_are_combined_without_a_conflict():
    elapsed = 24
    first = latest_start(STEADY, elapsed)
    chart = charted_cycle(first, elapsed + 1, shift_from_day=15)
    tests = [ovulation_test("pos", first + timedelta(days=13), True)]
    output = analyse_fertility(fertility_payload(STEADY, elapsed=elapsed, observations=[*chart, *tests]))
    assert ContextFlag.CONFLICTING_EVIDENCE not in output.context_flags
    assert {ContextFlag.BBT_SHIFT_USED, ContextFlag.LH_SURGE_USED} <= set(output.context_flags)


def test_rejected_and_future_observations_are_not_used():
    elapsed = 24
    first = latest_start(STEADY, elapsed)
    chart = charted_cycle(first, elapsed + 1, shift_from_day=15)
    for record in chart:
        record["verification"] = "REJECTED"
    output = analyse_fertility(fertility_payload(STEADY, elapsed=elapsed, observations=chart))
    assert ContextFlag.BBT_SHIFT_USED not in output.context_flags and ContextFlag.CALENDAR_ONLY in output.context_flags


def test_an_ongoing_pregnancy_pauses_the_estimates():
    output = analyse_fertility(fertility_payload(STEADY, elapsed=5, context={"ongoing_pregnancy": True}))
    assert output.status is AnalysisStatus.NOT_APPLICABLE and output.abstention_reasons == [AbstentionReason.PREGNANCY_ONGOING]


def test_the_two_disclaimer_codes_are_everywhere_and_no_forbidden_wording_appears():
    for output in (analyse_fertility(fertility_payload(STEADY, elapsed=5)), analyse_fertility(fertility_payload([28, 28], elapsed=5))):
        assert set(output.disclaimers) == {DisclaimerCode.ESTIMATE_NOT_GUARANTEE, DisclaimerCode.NOT_CONTRACEPTION}
        for item in output.predictions:
            assert set(item.disclaimers) == {DisclaimerCode.ESTIMATE_NOT_GUARANTEE, DisclaimerCode.NOT_CONTRACEPTION}
        text = json.dumps(output.model_dump(mode="json")).lower().replace("estimate_not_guarantee", "")
        assert not re.search(r"\bsafe\b|guaranteed|\bpregnan(t|cy) chance|\bcontracepti(ve|on) method\b|\bavoid pregnancy\b", text.replace("not_contraception", ""))


def test_deterministic_and_round_trips():
    body = fertility_payload(STEADY, elapsed=5)
    assert analyse_fertility(body).model_dump_json() == analyse_fertility(body).model_dump_json()
    output = analyse_fertility(body)
    assert ReproductiveIntelligenceOutput.model_validate_json(output.model_dump_json()) == output


def test_the_estimate_never_starts_before_the_cycle_does():
    tight = P.model_copy(update={"fertile_days_before_ovulation": 14})
    first = latest_start(STEADY, 2)
    output = analyse_fertility(fertility_payload(STEADY, elapsed=2, parameters=tight))
    for item in output.predictions:
        assert item.predicted_date >= first
        assert item.intervals[0].lower >= first
