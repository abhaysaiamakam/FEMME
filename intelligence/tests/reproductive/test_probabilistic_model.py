from datetime import date, timedelta

from app.reproductive.contracts.inputs import (
    ReproductiveIntelligenceInput,
)
from app.reproductive.evidence.assessment import (
    assess_reproductive_evidence,
)
from app.reproductive.prediction.models.base import (
    CycleLengthProbability,
    ModelResult,
    ModelStatus,
    PredictionContext,
)
from app.reproductive.prediction.models.probabilistic import (
    EmpiricalProbabilisticModel,
)


def build_context(intervals):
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
            "analysis_date": starts[-1].isoformat(),
            "cycle_history": cycles,
            "observations": [],
        }
    )

    assessment = assess_reproductive_evidence(payload)

    return PredictionContext(
        payload=payload,
        assessment=assessment,
    )


def test_empirical_model_generates_distribution():
    context = build_context([28, 28, 29, 29, 29, 30])

    result = EmpiricalProbabilisticModel().predict(context)

    assert result.status == ModelStatus.AVAILABLE
    assert len(result.predictions) == 1

    assert result.cycle_length_distribution == (
        CycleLengthProbability(28, 2 / 6),
        CycleLengthProbability(29, 3 / 6),
        CycleLengthProbability(30, 1 / 6),
    )

    assert sum(
        item.probability
        for item in result.cycle_length_distribution
    ) == 1.0


def test_empirical_model_uses_median_for_central_estimate():
    context = build_context([28, 28, 29, 29, 29, 30])

    result = EmpiricalProbabilisticModel().predict(context)

    prediction = result.predictions[0]

    assert prediction.predicted_date == (
        context.payload.cycle_history[-1].period_start
        + timedelta(days=29)
    )


def test_empirical_model_requires_six_intervals():
    context = build_context([28, 29, 28, 30, 29])

    result = EmpiricalProbabilisticModel().predict(context)

    assert result.status == ModelStatus.INSUFFICIENT_DATA
    assert result.predictions == ()
    assert result.cycle_length_distribution == ()
    assert result.limitations


def test_empirical_model_preserves_high_variability():
    context = build_context([24, 28, 34, 25, 30, 32])

    result = EmpiricalProbabilisticModel().predict(context)

    assert result.status == ModelStatus.AVAILABLE
    assert len(result.cycle_length_distribution) > 1
    assert any(
        "vary substantially" in limitation
        for limitation in result.limitations
    )


def test_empirical_model_does_not_claim_calibrated_confidence():
    context = build_context([28, 28, 29, 29, 29, 30])

    result = EmpiricalProbabilisticModel().predict(context)

    prediction = result.predictions[0]

    assert prediction.lower_bound is None
    assert prediction.upper_bound is None
    assert prediction.interval_level is None
    assert any(
        "not calibrated" in limitation
        for limitation in prediction.limitations
    )


def test_empirical_model_is_deterministic():
    context = build_context([28, 28, 29, 29, 29, 30])
    model = EmpiricalProbabilisticModel()

    first = model.predict(context)
    second = model.predict(context)

    assert first == second


def test_probability_distribution_must_sum_to_one():
    try:
        ModelResult(
            model_name="test",
            model_version="1",
            status=ModelStatus.AVAILABLE,
            cycle_length_distribution=(
                CycleLengthProbability(28, 0.4),
                CycleLengthProbability(29, 0.4),
            ),
        )
    except ValueError as error:
        assert "sum to 1" in str(error)
    else:
        raise AssertionError(
            "Invalid probability distribution was accepted."
        )


def test_unavailable_model_cannot_return_distribution():
    try:
        ModelResult(
            model_name="test",
            model_version="1",
            status=ModelStatus.INSUFFICIENT_DATA,
            cycle_length_distribution=(
                CycleLengthProbability(28, 1.0),
            ),
        )
    except ValueError as error:
        assert "Unavailable models" in str(error)
    else:
        raise AssertionError(
            "Unavailable model returned a distribution."
        )
