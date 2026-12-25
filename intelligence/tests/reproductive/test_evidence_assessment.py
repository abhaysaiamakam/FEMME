from app.reproductive.contracts.inputs import (
    ReproductiveIntelligenceInput,
)
from app.reproductive.contracts.outputs import ExclusionReason
from app.reproductive.evidence.assessment import (
    assess_reproductive_evidence,
)


def make_cycle(
    record_id,
    start,
    end=None,
    verification="UNVERIFIED",
):
    return {
        "id": record_id,
        "period_start": start,
        "period_end": end,
        "source": "USER_ENTERED",
        "verification": verification,
    }


def make_observation(
    record_id,
    observed_on,
    verification="UNVERIFIED",
):
    return {
        "id": record_id,
        "type": "OVULATION_TEST",
        "observed_on": observed_on,
        "value_code": "POSITIVE",
        "source": "USER_ENTERED",
        "verification": verification,
    }


def assess(cycles=None, observations=None, analysis_date="2026-11-24"):
    payload = ReproductiveIntelligenceInput.model_validate(
        {
            "analysis_date": analysis_date,
            "cycle_history": cycles or [],
            "observations": observations or [],
        }
    )
    return assess_reproductive_evidence(payload)


def exclusion_map(records):
    return {
        record.record_id: record.reason
        for record in records
    }


def test_rejected_cycle_is_excluded():
    result = assess(
        cycles=[
            make_cycle(
                "cycle-1",
                "2026-01-01",
                "2026-01-05",
                "REJECTED",
            )
        ]
    )

    assert exclusion_map(result.excluded_records) == {
        "cycle-1": ExclusionReason.REJECTED_RECORD
    }
    assert result.accepted_cycle_record_ids == []


def test_unverified_cycle_is_retained_and_flagged():
    result = assess(
        cycles=[
            make_cycle("cycle-1", "2026-01-01", "2026-01-05")
        ]
    )

    assert result.accepted_cycle_record_ids == ["cycle-1"]
    assert result.unverified_cycle_record_ids == ["cycle-1"]


def test_future_cycle_is_excluded():
    result = assess(
        cycles=[
            make_cycle("cycle-1", "2026-12-01", "2026-12-05")
        ]
    )

    assert exclusion_map(result.excluded_records) == {
        "cycle-1": ExclusionReason.FUTURE_DATED_RECORD
    }


def test_future_ended_cycle_is_excluded():
    result = assess(
        cycles=[
            make_cycle("cycle-1", "2026-11-20", "2026-11-25")
        ]
    )

    assert exclusion_map(result.excluded_records) == {
        "cycle-1": ExclusionReason.FUTURE_DATED_RECORD
    }


def test_invalid_period_order_is_reported_by_engine():
    result = assess(
        cycles=[
            make_cycle("cycle-1", "2026-01-10", "2026-01-05")
        ]
    )

    assert exclusion_map(result.excluded_records) == {
        "cycle-1": ExclusionReason.INVALID_PERIOD_ORDER
    }


def test_duplicate_cycle_ids_exclude_all_occurrences():
    result = assess(
        cycles=[
            make_cycle("cycle-1", "2026-01-01", "2026-01-05"),
            make_cycle("cycle-1", "2026-02-01", "2026-02-05"),
        ]
    )

    assert exclusion_map(result.excluded_records) == {
        "cycle-1": ExclusionReason.DUPLICATE_RECORD
    }
    assert result.accepted_cycle_record_ids == []


def test_duplicate_cycle_start_dates_exclude_all_conflicts():
    result = assess(
        cycles=[
            make_cycle("cycle-1", "2026-01-01", "2026-01-05"),
            make_cycle("cycle-2", "2026-01-01", "2026-01-04"),
        ]
    )

    assert exclusion_map(result.excluded_records) == {
        "cycle-1": ExclusionReason.DUPLICATE_RECORD,
        "cycle-2": ExclusionReason.DUPLICATE_RECORD,
    }


def test_overlapping_intervals_exclude_both_cycles():
    result = assess(
        cycles=[
            make_cycle("cycle-1", "2026-01-01", "2026-01-05"),
            make_cycle("cycle-2", "2026-01-05", "2026-01-09"),
        ]
    )

    assert exclusion_map(result.excluded_records) == {
        "cycle-1": ExclusionReason.OVERLAPPING_PERIOD,
        "cycle-2": ExclusionReason.OVERLAPPING_PERIOD,
    }


def test_adjacent_non_overlapping_intervals_are_retained():
    result = assess(
        cycles=[
            make_cycle("cycle-1", "2026-01-01", "2026-01-05"),
            make_cycle("cycle-2", "2026-01-06", "2026-01-10"),
        ]
    )

    assert result.accepted_cycle_record_ids == [
        "cycle-1",
        "cycle-2",
    ]
    assert result.excluded_records == []



def test_observed_start_intervals_are_calculated():
    result = assess(
        cycles=[
            make_cycle("cycle-1", "2026-01-01", "2026-01-05"),
            make_cycle("cycle-2", "2026-01-29", "2026-02-02"),
            make_cycle("cycle-3", "2026-02-26", "2026-03-02"),
        ]
    )

    assert result.observed_start_intervals_days == [28, 28]
    assert result.observed_interval_count == 2
    assert result.median_observed_interval_days == 28.0
    assert result.minimum_observed_interval_days == 28
    assert result.maximum_observed_interval_days == 28




def test_missing_period_end_is_retained_with_limitation():
    result = assess(
        cycles=[
            make_cycle("cycle-1", "2026-01-01"),
            make_cycle("cycle-2", "2026-01-29", "2026-02-02"),
        ]
    )

    assert result.accepted_cycle_record_ids == [
        "cycle-1",
        "cycle-2",
    ]
    assert any(
        "no period end date" in limitation
        for limitation in result.limitations
    )


def test_rejected_observation_is_excluded():
    result = assess(
        observations=[
            make_observation(
                "observation-1",
                "2026-01-15",
                "REJECTED",
            )
        ]
    )

    assert exclusion_map(
        result.observation_excluded_records
    ) == {
        "observation-1": ExclusionReason.REJECTED_RECORD
    }


def test_unverified_observation_is_retained():
    result = assess(
        observations=[
            make_observation("observation-1", "2026-01-15")
        ]
    )

    assert result.accepted_observation_ids == ["observation-1"]
    assert result.unverified_observation_ids == ["observation-1"]


def test_future_observation_is_excluded():
    result = assess(
        observations=[
            make_observation("observation-1", "2026-12-01")
        ]
    )

    assert exclusion_map(
        result.observation_excluded_records
    ) == {
        "observation-1": ExclusionReason.FUTURE_DATED_RECORD
    }


def test_duplicate_observation_ids_exclude_all_occurrences():
    result = assess(
        observations=[
            make_observation("observation-1", "2026-01-15"),
            make_observation("observation-1", "2026-01-16"),
        ]
    )

    assert exclusion_map(
        result.observation_excluded_records
    ) == {
        "observation-1": ExclusionReason.DUPLICATE_RECORD
    }
    assert result.accepted_observation_ids == []


def test_cycle_and_observation_assessment_are_independent():
    result = assess(
        cycles=[
            make_cycle(
                "cycle-1",
                "2026-01-01",
                "2026-01-05",
                "REJECTED",
            )
        ],
        observations=[
            make_observation("observation-1", "2026-01-15")
        ],
    )

    assert result.accepted_cycle_record_ids == []
    assert result.accepted_observation_ids == ["observation-1"]


def test_assessment_is_deterministic():
    cycles = [
        make_cycle("cycle-2", "2026-01-29", "2026-02-02"),
        make_cycle("cycle-1", "2026-01-01", "2026-01-05"),
    ]

    first = assess(cycles=cycles)
    second = assess(cycles=cycles)

    assert first.model_dump() == second.model_dump()

def test_observation_association_reports_cycle_not_included():
    result = assess(
        observations=[
            make_observation(
                "observation-1",
                "2026-01-15",
            ) | {"cycle_record_id": "cycle-not-supplied"}
        ]
    )

    assert len(result.observation_association_findings) == 1

    finding = result.observation_association_findings[0]
    assert finding.observation_id == "observation-1"
    assert finding.cycle_record_id == "cycle-not-supplied"
    assert finding.status.value == "CYCLE_NOT_INCLUDED"


def test_observation_association_reports_excluded_cycle():
    result = assess(
        cycles=[
            make_cycle(
                "cycle-1",
                "2026-01-01",
                "2026-01-05",
                "REJECTED",
            )
        ],
        observations=[
            make_observation(
                "observation-1",
                "2026-01-15",
            ) | {"cycle_record_id": "cycle-1"}
        ],
    )

    assert len(result.observation_association_findings) == 1

    finding = result.observation_association_findings[0]
    assert finding.observation_id == "observation-1"
    assert finding.cycle_record_id == "cycle-1"
    assert finding.status.value == "CYCLE_EXCLUDED"

    # The observation remains independently accepted.
    assert result.accepted_observation_ids == ["observation-1"]


def test_assessment_is_independent_of_input_order():
    cycles = [
        make_cycle("cycle-3", "2026-03-01", "2026-03-05"),
        make_cycle("cycle-1", "2026-01-01", "2026-01-05"),
        make_cycle("cycle-2", "2026-02-01", "2026-02-05"),
    ]

    observations = [
        make_observation(
            "observation-2",
            "2026-02-15",
        ) | {"cycle_record_id": "cycle-2"},
        make_observation(
            "observation-1",
            "2026-01-15",
        ) | {"cycle_record_id": "cycle-1"},
    ]

    forward = assess(cycles=cycles, observations=observations)
    reversed_input = assess(
        cycles=list(reversed(cycles)),
        observations=list(reversed(observations)),
    )

    assert forward.model_dump() == reversed_input.model_dump()
