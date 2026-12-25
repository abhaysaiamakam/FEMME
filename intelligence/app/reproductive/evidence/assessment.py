
from __future__ import annotations

from collections import Counter, defaultdict
from itertools import pairwise
from statistics import median

from app.reproductive.contracts.inputs import (
    ReproductiveIntelligenceInput,
    VerificationStatus,
)
from app.reproductive.contracts.outputs import (
    CycleAnalysis,
    ExcludedRecord,
    ExclusionReason,
    ObservationAssociationFinding,
    ObservationAssociationStatus,
)


def assess_reproductive_evidence(
    payload: ReproductiveIntelligenceInput,
) -> CycleAnalysis:
    """Assess reproductive evidence without generating predictions."""

    cycles = payload.cycle_history
    observations = payload.observations
    analysis_date = payload.analysis_date

    cycle_exclusions: dict[str, ExclusionReason] = {}
    observation_exclusions: dict[str, ExclusionReason] = {}
    limitations: list[str] = []

    # 1. Exclude every occurrence of duplicate record IDs.

    cycle_id_counts = Counter(record.id for record in cycles)
    observation_id_counts = Counter(record.id for record in observations)

    for record_id, count in cycle_id_counts.items():
        if count > 1:
            cycle_exclusions[record_id] = ExclusionReason.DUPLICATE_RECORD

    for record_id, count in observation_id_counts.items():
        if count > 1:
            observation_exclusions[record_id] = (
                ExclusionReason.DUPLICATE_RECORD
            )

    # 2. Assess individual cycle records.
    # Precedence: duplicate ID, rejected, invalid order, future date.

    for record in cycles:
        if record.id in cycle_exclusions:
            continue

        if record.verification == VerificationStatus.REJECTED:
            cycle_exclusions[record.id] = ExclusionReason.REJECTED_RECORD
            continue

        if (
            record.period_end is not None
            and record.period_end < record.period_start
        ):
            cycle_exclusions[record.id] = (
                ExclusionReason.INVALID_PERIOD_ORDER
            )
            continue

        if (
            record.period_start > analysis_date
            or (
                record.period_end is not None
                and record.period_end > analysis_date
            )
        ):
            cycle_exclusions[record.id] = (
                ExclusionReason.FUTURE_DATED_RECORD
            )

    # 3. Detect duplicate cycle start dates.

    cycles_by_start = defaultdict(list)

    for record in cycles:
        if record.id not in cycle_exclusions:
            cycles_by_start[record.period_start].append(record)

    for records in cycles_by_start.values():
        if len(records) > 1:
            for record in records:
                cycle_exclusions[record.id] = (
                    ExclusionReason.DUPLICATE_RECORD
                )

    # 4. Detect overlaps between known, complete intervals.

    eligible_cycles = sorted(
        (
            record
            for record in cycles
            if record.id not in cycle_exclusions
            and record.period_end is not None
        ),
        key=lambda record: (record.period_start, record.id),
    )

    overlapping_ids: set[str] = set()

    for index, first in enumerate(eligible_cycles):
        for second in eligible_cycles[index + 1:]:
            if (
                first.period_start <= second.period_end
                and second.period_start <= first.period_end
            ):
                overlapping_ids.add(first.id)
                overlapping_ids.add(second.id)

    for record_id in overlapping_ids:
        cycle_exclusions[record_id] = (
            ExclusionReason.OVERLAPPING_PERIOD
        )

    # 5. Assess observations independently.

    for record in observations:
        if record.id in observation_exclusions:
            continue

        if record.verification == VerificationStatus.REJECTED:
            observation_exclusions[record.id] = (
                ExclusionReason.REJECTED_RECORD
            )
            continue

        if record.observed_on > analysis_date:
            observation_exclusions[record.id] = (
                ExclusionReason.FUTURE_DATED_RECORD
            )

    # 6. Build accepted evidence collections.

    accepted_cycles = sorted(
        (
            record
            for record in cycles
            if record.id not in cycle_exclusions
        ),
        key=lambda record: (record.period_start, record.id),
    )

    accepted_observations = sorted(
        (
            record
            for record in observations
            if record.id not in observation_exclusions
        ),
        key=lambda record: record.id,
    )

    accepted_cycle_ids = [
        record.id for record in accepted_cycles
    ]

    accepted_observation_ids = [
        record.id for record in accepted_observations
    ]

    unverified_cycle_ids = [
        record.id
        for record in accepted_cycles
        if record.verification == VerificationStatus.UNVERIFIED
    ]

    unverified_observation_ids = [
        record.id
        for record in accepted_observations
        if record.verification == VerificationStatus.UNVERIFIED
    ]

    # 7. Resolve observation-to-cycle associations.
    # Missing associations do not invalidate observations.

    supplied_cycle_ids = {record.id for record in cycles}
    accepted_cycle_id_set = set(accepted_cycle_ids)

    association_findings = []

    for observation in accepted_observations:
        cycle_record_id = observation.cycle_record_id

        if cycle_record_id is None:
            continue

        if cycle_record_id not in supplied_cycle_ids:
            association_findings.append(
                ObservationAssociationFinding(
                    observation_id=observation.id,
                    cycle_record_id=cycle_record_id,
                    status=ObservationAssociationStatus.CYCLE_NOT_INCLUDED,
                )
            )
        elif cycle_record_id not in accepted_cycle_id_set:
            association_findings.append(
                ObservationAssociationFinding(
                    observation_id=observation.id,
                    cycle_record_id=cycle_record_id,
                    status=ObservationAssociationStatus.CYCLE_EXCLUDED,
                )
            )

    association_findings.sort(
        key=lambda finding: (
            finding.observation_id,
            finding.cycle_record_id,
            finding.status.value,
        )
    )

    if association_findings:
        limitations.append(
            "Some observations reference cycle records that were not "
            "included or were excluded from this assessment. "
            "Their associations could not be fully resolved."
        )

    # 8. Calculate observed intervals between consecutive start dates.

    observed_intervals = [
        (following.period_start - previous.period_start).days
        for previous, following in pairwise(accepted_cycles)
    ]

    if any(record.period_end is None for record in accepted_cycles):
        limitations.append(
            "One or more accepted cycles have no period end date; "
            "their interval overlap could not be fully assessed."
        )

    if unverified_cycle_ids or unverified_observation_ids:
        limitations.append(
            "Some accepted evidence is unverified and should be "
            "interpreted with appropriate uncertainty."
        )

    if len(accepted_cycles) < 2:
        limitations.append(
            "At least two accepted cycle start dates are required "
            "to calculate an observed start interval."
        )

    if not accepted_observations and observations:
        limitations.append(
            "No reproductive observations were accepted."
        )

    # 9. Return deterministic assessment.

    return CycleAnalysis(
        accepted_cycle_record_ids=accepted_cycle_ids,
        accepted_observation_ids=accepted_observation_ids,
        unverified_cycle_record_ids=unverified_cycle_ids,
        unverified_observation_ids=unverified_observation_ids,
        observed_start_intervals_days=observed_intervals,
        observed_interval_count=len(observed_intervals),
        median_observed_interval_days=(
            float(median(observed_intervals))
            if observed_intervals
            else None
        ),
        minimum_observed_interval_days=(
            min(observed_intervals)
            if observed_intervals
            else None
        ),
        maximum_observed_interval_days=(
            max(observed_intervals)
            if observed_intervals
            else None
        ),
        observation_association_findings=association_findings,
        excluded_records=[
            ExcludedRecord(record_id=record_id, reason=reason)
            for record_id, reason in sorted(cycle_exclusions.items())
        ],
        observation_excluded_records=[
            ExcludedRecord(record_id=record_id, reason=reason)
            for record_id, reason in sorted(
                observation_exclusions.items()
            )
        ],
        limitations=limitations,
    )
