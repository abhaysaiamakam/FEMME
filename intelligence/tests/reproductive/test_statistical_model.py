from datetime import date, timedelta

from app.reproductive.contracts.inputs import (
    ReproductiveIntelligenceInput,
)
from app.reproductive.evidence.assessment import (
    assess_reproductive_evidence,
)
from app.reproductive.prediction.models.base import (
    ModelStatus,
    PredictionContext,
)
from app.reproductive.prediction.models.statistical import (
    StatisticalPredictionModel,
)


def build_context(intervals, analysis_date=None):
    starts = [date(2026, 1, 1)]

    for interval in intervals:
        starts.append(
            starts[-1] + timedelta(days=interval)
        )

    cycles = [
        {
            "id": f"cycle-{index + 1}",
            "period_start": start.isoformat(),
            "period_end": start.isoformat(),
            "source": "USER_ENTERED",
            "verification": "USER_CONFIRMED",
        }
        for index, start in enumerate(starts)
    ]

    payload = ReproductiveIntelligenceInput.model_validate(
        {
            "analysis_date": (
                analysis_date or starts[-1]
            ).isoformat(),
            "cycle_history": cycles,
            "observations": [],
        }
    )

    assessment = assess_reproductive_evidence(payload)

    return PredictionContext(
        payload=payload,
        assessment=assessment,
    )


def test_statistical_model_generates_next_period_estimate():
    context = build_context([28, 29, 28])

    result = StatisticalPredictionModel().predict(context)

    assert result.status == ModelStatus.AVAILABLE
    assert len(result.predictions) == 1

    prediction = result.predictions[0]

    assert prediction.type.value == "NEXT_PERIOD"
    assert prediction.predicted_date == (
        context.payload.cycle_history[-1].period_start
        + timedelta(days=28)
    )
    assert prediction.evidence_record_ids == (
        "cycle-1",
        "cycle-2",
        "cycle-3",
        "cycle-4",
    )
    assert prediction.algorithm_version == "1.0.0"
    assert prediction.lower_bound is None
    assert prediction.upper_bound is None


def test_statistical_model_withholds_insufficient_history():
    context = build_context([28, 29])

    result = StatisticalPredictionModel().predict(context)

    assert result.status == ModelStatus.INSUFFICIENT_DATA
    assert result.predictions == ()
    assert result.limitations


def test_statistical_model_flags_high_variability():
    context = build_context([24, 28, 34])

    result = StatisticalPredictionModel().predict(context)

    assert result.status == ModelStatus.AVAILABLE
    assert len(result.predictions) == 1

    prediction = result.predictions[0]

    assert any(
        "vary substantially" in limitation
        for limitation in prediction.limitations
    )


def test_statistical_model_withholds_stale_estimate():
    context = build_context(
        [28, 29, 28],
        analysis_date=date(2026, 12, 31),
    )

    result = StatisticalPredictionModel().predict(context)

    assert result.status == ModelStatus.NOT_APPLICABLE
    assert result.predictions == ()


def test_statistical_model_is_deterministic():
    context = build_context([28, 29, 28])
    model = StatisticalPredictionModel()

    first = model.predict(context)
    second = model.predict(context)

    assert first == second
