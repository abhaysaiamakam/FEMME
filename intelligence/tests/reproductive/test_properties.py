"""Property tests with seeded random inputs (no extra dependency): invariants that must hold for any history."""

from __future__ import annotations

import itertools
from datetime import date, timedelta
from random import Random

import pytest

from app.reproductive.contracts.inputs import ReproductiveIntelligenceInput
from app.reproductive.contracts.outputs import AnalysisStatus
from app.reproductive.prediction.engine import analyse

SEEDS = range(40)


def random_payload(seed: int) -> ReproductiveIntelligenceInput:
    rng = Random(seed)
    count = rng.randint(0, 30)
    start = date(2024, 1, 1) + timedelta(days=rng.randint(0, 200))
    records = []
    current = start
    for index in range(count):
        record = {
            "id": f"r{index}",
            "period_start": current.isoformat(),
            "source": rng.choice(["USER_ENTERED", "CLINICIAN_ENTERED", "DEVICE_IMPORTED"]),
            "verification": rng.choice(["UNVERIFIED", "USER_CONFIRMED", "CLINICIAN_CONFIRMED", "REJECTED"]),
        }
        if rng.random() < 0.7:
            record["period_end"] = (current + timedelta(days=rng.randint(-1, 9))).isoformat()
        records.append(record)
        current += timedelta(days=rng.choice([rng.randint(1, 12), rng.randint(20, 40), rng.randint(20, 40), rng.randint(40, 120)]))
    rng.shuffle(records)
    if records and rng.random() < 0.2:
        records.append(dict(rng.choice(records)))                        # a repeated identifier
    context = {"ongoing_pregnancy": rng.random() < 0.1, "active_contraception": rng.sample(["COMBINED_PILL", "COPPER_IUD", "IMPLANT"], rng.randint(0, 2))}
    return ReproductiveIntelligenceInput.model_validate(
        {"analysis_date": (start + timedelta(days=rng.randint(-30, 900))).isoformat(), "cycle_history": records, "context": context}
    )


@pytest.mark.parametrize("seed", SEEDS)
def test_invariants_hold_for_arbitrary_histories(seed):
    body = random_payload(seed)
    output = analyse(body)

    assert {"ESTIMATE_NOT_GUARANTEE", "NOT_CONTRACEPTION"} == {code.value for code in output.disclaimers}
    if body.context.ongoing_pregnancy:
        assert output.status is AnalysisStatus.NOT_APPLICABLE
        assert output.predictions == []
        return

    if output.status is AnalysisStatus.GENERATED:
        prediction = output.predictions[0]
        inner = next(b for b in prediction.intervals if b.level == 0.8)
        outer = next(b for b in prediction.intervals if b.level == 0.9)
        assert prediction.predicted_date > body.analysis_date
        assert outer.lower <= inner.lower <= prediction.predicted_date <= inner.upper <= outer.upper
        assert inner.lower > body.analysis_date
        assert abs(sum(c.weight for c in prediction.model_contributions) - 1.0) < 1e-9
        assert prediction.evidence_record_ids
        assert set(prediction.evidence_record_ids) <= {record.id for record in body.cycle_history}
        usable = set(output.cycle_analysis.accepted_cycle_record_ids) | set(output.data_quality.recovered_record_ids)
        assert set(prediction.evidence_record_ids) <= usable
        assert output.abstention_reasons == []
        assert prediction.confidence is None or 0 <= prediction.confidence <= 1
    else:
        assert output.predictions == []
        assert output.abstention_reasons


@pytest.mark.parametrize("seed", SEEDS)
def test_determinism_and_order_independence(seed):
    body = random_payload(seed)
    first = analyse(body)
    assert analyse(body).model_dump_json() == first.model_dump_json()
    if len({record.id for record in body.cycle_history}) == len(body.cycle_history):
        reordered = ReproductiveIntelligenceInput.model_validate(
            {"analysis_date": body.analysis_date.isoformat(), "context": body.context.model_dump(mode="json"),
             "cycle_history": [r.model_dump(mode="json") for r in reversed(body.cycle_history)]}
        )
        assert analyse(reordered).predictions == first.predictions


@pytest.mark.parametrize("seed", range(15))
def test_adding_a_rejected_record_changes_no_estimate(seed):
    body = random_payload(seed)
    if body.context.ongoing_pregnancy:
        return
    extra = {"id": "zz-rejected", "period_start": (body.analysis_date - timedelta(days=3)).isoformat(), "source": "USER_ENTERED", "verification": "REJECTED"}
    with_extra = ReproductiveIntelligenceInput.model_validate(
        {"analysis_date": body.analysis_date.isoformat(), "context": body.context.model_dump(mode="json"),
         "cycle_history": [r.model_dump(mode="json") for r in body.cycle_history] + [extra]}
    )
    assert analyse(with_extra).predictions == analyse(body).predictions


def test_confidence_never_rises_just_because_records_are_duplicated():
    intervals = [28, 29, 27, 30, 28, 29, 28, 27, 29, 28, 28, 29, 27, 30]
    start = date(2025, 1, 1)
    days = [0] + list(itertools.accumulate(intervals))
    records = [{"id": f"c{i}", "period_start": (start + timedelta(days=d)).isoformat(), "source": "USER_ENTERED", "verification": "USER_CONFIRMED"} for i, d in enumerate(days)]
    base = {"analysis_date": (start + timedelta(days=days[-1] + 3)).isoformat(), "cycle_history": records}
    duplicated = {**base, "cycle_history": records + [{**r, "id": f"dup{r['id']}"} for r in records]}
    first = analyse(ReproductiveIntelligenceInput.model_validate(base))
    second = analyse(ReproductiveIntelligenceInput.model_validate(duplicated))
    # Every duplicated start date is excluded, so a duplicate can only remove evidence, never add certainty.
    assert second.status is AnalysisStatus.INSUFFICIENT_DATA or second.predictions[0].confidence in (None, first.predictions[0].confidence)
