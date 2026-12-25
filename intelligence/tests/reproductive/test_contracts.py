
import pytest
from pydantic import ValidationError

from app.reproductive.contracts.inputs import (
    CycleHistoryRecord,
    ReproductiveIntelligenceInput,
    ReproductiveObservationRecord,
)


def make_cycle(**overrides):
    payload = {
        "id": "cycle-001",
        "period_start": "2026-01-01",
        "period_end": "2026-01-05",
        "bleeding_intensity": "MEDIUM",
        "source": "USER_ENTERED",
        "verification": "UNVERIFIED",
    }
    payload.update(overrides)
    return payload


def test_valid_cycle_record():
    record = CycleHistoryRecord.model_validate(make_cycle())

    assert record.id == "cycle-001"
    assert record.period_start.isoformat() == "2026-01-01"
    assert record.source.value == "USER_ENTERED"


@pytest.mark.parametrize(
    "value",
    [
        "2026-02-30",
        "2026-13-01",
        "01-02-2026",
        "2026-1-01",
        "2026-01-01T00:00:00Z",
    ],
)
def test_invalid_calendar_dates_are_rejected(value):
    with pytest.raises(ValidationError):
        CycleHistoryRecord.model_validate(
            make_cycle(period_start=value)
        )


def test_input_contract_preserves_invalid_period_order_for_assessment():
    record = CycleHistoryRecord.model_validate(
        make_cycle(
            period_start="2026-01-10",
            period_end="2026-01-05",
        )
    )

    assert record.period_start.isoformat() == "2026-01-10"
    assert record.period_end.isoformat() == "2026-01-05"


def test_unknown_fields_are_rejected():
    with pytest.raises(ValidationError):
        CycleHistoryRecord.model_validate(
            make_cycle(notes="private information")
        )


def test_rejected_provenance_is_preserved():
    record = CycleHistoryRecord.model_validate(
        make_cycle(verification="REJECTED")
    )

    assert record.verification.value == "REJECTED"


def test_valid_observation():
    observation = ReproductiveObservationRecord.model_validate(
        {
            "id": "observation-001",
            "cycle_record_id": "cycle-001",
            "type": "OVULATION_TEST",
            "observed_on": "2026-01-15",
            "value_code": "POSITIVE",
            "source": "USER_ENTERED",
            "verification": "UNVERIFIED",
        }
    )

    assert observation.type.value == "OVULATION_TEST"
    assert observation.value_code.value == "POSITIVE"


def test_naive_observation_timestamp_is_rejected():
    with pytest.raises(ValidationError):
        ReproductiveObservationRecord.model_validate(
            {
                "id": "observation-002",
                "type": "BASAL_BODY_TEMPERATURE",
                "observed_on": "2026-01-15",
                "observed_at": "2026-01-15T06:30:00",
                "source": "USER_ENTERED",
                "verification": "UNVERIFIED",
            }
        )


def test_input_contract_defaults_to_empty_history():
    payload = ReproductiveIntelligenceInput.model_validate(
        {"analysis_date": "2026-11-24"}
    )

    assert payload.cycle_history == []
    assert payload.observations == []


def test_input_contract_rejects_unknown_fields():
    with pytest.raises(ValidationError):
        ReproductiveIntelligenceInput.model_validate(
            {
                "analysis_date": "2026-11-24",
                "patient_notes": "private information",
            }
        )



from datetime import date, datetime

from app.reproductive.contracts.outputs import (
    PredictionCandidate,
    ReproductiveIntelligenceOutput,
)


def make_output(**overrides):
    payload = {
        "status": "GENERATED",
        "analyzed_on": "2026-11-24",
        "cycle_analysis": {},
        "predictions": [],
        "algorithm_version": "test-1.0",
    }
    payload.update(overrides)
    return payload


def make_prediction(**overrides):
    payload = {
        "type": "NEXT_PERIOD",
        "predicted_date": "2026-12-20",
        "explanation": "Test prediction",
        "algorithm_version": "test-1.0",
    }
    payload.update(overrides)
    return payload


def test_output_accepts_strict_calendar_date():
    output = ReproductiveIntelligenceOutput.model_validate(make_output())

    assert output.analyzed_on == date(2026, 11, 24)


def test_output_rejects_timestamp_as_analysis_date():
    with pytest.raises(ValidationError):
        ReproductiveIntelligenceOutput.model_validate(
            make_output(analyzed_on="2026-11-24T10:30:00Z")
        )


def test_output_rejects_invalid_analysis_date():
    with pytest.raises(ValidationError):
        ReproductiveIntelligenceOutput.model_validate(
            make_output(analyzed_on="2026-02-30")
        )


def test_output_rejects_datetime_object_as_analysis_date():
    with pytest.raises(TypeError):
        ReproductiveIntelligenceOutput.model_validate(
            make_output(analyzed_on=datetime(2026, 11, 24, 10, 30))
        )


def test_prediction_accepts_strict_calendar_date():
    prediction = PredictionCandidate.model_validate(make_prediction())

    assert prediction.predicted_date == date(2026, 12, 20)


def test_prediction_rejects_timestamp():
    with pytest.raises(ValidationError):
        PredictionCandidate.model_validate(
            make_prediction(predicted_date="2026-12-20T10:30:00Z")
        )


def test_prediction_rejects_datetime_object():
    with pytest.raises(TypeError):
        PredictionCandidate.model_validate(
            make_prediction(
                predicted_date=datetime(2026, 12, 20, 10, 30)
            )
        )
