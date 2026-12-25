from app.reproductive.contracts.inputs import (
    ReproductiveIntelligenceInput,
)
from app.reproductive.evidence.assessment import (
    assess_reproductive_evidence,
)
from app.reproductive.prediction.policy import (
    calculate_next_period_date,
    evaluate_prediction_eligibility,
)


def make_cycle(record_id, start, end):
    return {
        "id": record_id,
        "period_start": start,
        "period_end": end,
        "source": "USER_ENTERED",
        "verification": "USER_CONFIRMED",
    }


def build_payload(intervals):
    starts = ["2026-01-01"]

    for interval in intervals:
        from datetime import date, timedelta

        next_start = date.fromisoformat(starts[-1]) + timedelta(
            days=interval
        )
        starts.append(next_start.isoformat())

    cycles = [
        make_cycle(
            f"cycle-{index + 1}",
            start,
            start,
        )
        for index, start in enumerate(starts)
    ]

    return ReproductiveIntelligenceInput.model_validate(
        {
            "analysis_date": "2026-11-24",
            "cycle_history": cycles,
            "observations": [],
        }
    )


def evaluate(intervals):
    payload = build_payload(intervals)
    assessment = assess_reproductive_evidence(payload)

    return evaluate_prediction_eligibility(payload, assessment)


def test_three_intervals_are_sufficient():
    result = evaluate([28, 29, 28])

    assert result.eligible is True
    assert result.selected_intervals_days == (28, 29, 28)
    assert result.median_interval_days == 28.0


def test_fewer_than_three_intervals_are_insufficient():
    result = evaluate([28, 29])

    assert result.eligible is False
    assert result.median_interval_days == 28.5
    assert result.high_variability is False


def test_only_six_most_recent_intervals_are_selected():
    result = evaluate([25, 26, 27, 28, 29, 30, 31, 32])

    assert result.eligible is True
    assert result.selected_intervals_days == (
        27, 28, 29, 30, 31, 32
    )
    assert result.median_interval_days == 29.5


def test_high_variability_is_flagged():
    result = evaluate([24, 28, 34])

    assert result.eligible is True
    assert result.high_variability is True
    assert result.interval_range_days == 10
    assert result.limitations


def test_seven_day_range_is_not_flagged_as_high_variability():
    result = evaluate([25, 28, 32])

    assert result.eligible is True
    assert result.interval_range_days == 7
    assert result.high_variability is False


def test_next_period_date_calculation():
    from datetime import date

    result = calculate_next_period_date(
        date(2026, 11, 1),
        28.0,
    )

    assert result == date(2026, 11, 29)
