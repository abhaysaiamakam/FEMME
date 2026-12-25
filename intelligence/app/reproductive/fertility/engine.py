"""Ovulation and fertile-window estimates (M7.2, REP-040): the mechanism, with every clinical number from a rule.

Pure and deterministic like the next-period engine. The request must carry `fertility` parameters taken from an
approved registry rule; without them nothing here runs (the route calls the next-period engine instead). The
estimates are for the current cycle, from the latest accepted period start to the analysis date:

1. her own observations first: a sustained basal-temperature shift, or the first positive ovulation test;
2. only if there are none, the calendar: her next-period estimate minus the rule's luteal phase, and only when her
   cycle lengths are steady enough by the rule's own limit (otherwise withheld, with the reason).

Bands come from the rule's stated spreads and claim no coverage (calibration basis RULE_SPREAD, no level).
"""

from __future__ import annotations

from datetime import date, timedelta

from app.reproductive.contracts.inputs import (
    HORMONAL_METHODS,
    FertilityParameters,
    ReproductiveIntelligenceInput,
)
from app.reproductive.contracts.outputs import (
    AbstentionReason,
    AnalysisStatus,
    CalibrationBasis,
    ContextFlag,
    IntervalBand,
    ModelContribution,
    PredictionCandidate,
    PredictionType,
    ReproductiveIntelligenceOutput,
)
from app.reproductive.evidence.assessment import assess_reproductive_evidence
from app.reproductive.fertility.evidence import (
    OvulationEvidence,
    daily_temperatures,
    detect_bbt_shift,
    first_lh_surge,
)
from app.reproductive.prediction.engine import (
    DISCLAIMERS,
    analyse,
    data_quality_of,
)
from app.reproductive.prediction.engine import build_output as _build_output
from app.reproductive.prediction.features import STALE_HISTORY_DAYS, extract_features

FERTILITY_ENGINE_VERSION = "reproductive-fertility-engine-1.1.0"


def build_output(*args, **kwargs) -> ReproductiveIntelligenceOutput:
    return _build_output(*args, version=FERTILITY_ENGINE_VERSION, **kwargs)


WEIGHT_FLOOR_DAYS = 0.5
CALENDAR_ID = "fertility_calendar"


def _calendar_evidence(
    payload: ReproductiveIntelligenceInput,
    parameters: FertilityParameters,
    range_days: int | None,
) -> tuple[OvulationEvidence | None, str | None]:
    """Ovulation from the next-period estimate, or the reason it is withheld."""

    ended = payload.context.hormonal_contraception_ended_on
    too_little = "There is not yet enough regular history for a calendar estimate."
    if ended is not None:
        too_little = "There is not yet enough regular history since hormonal contraception ended for a calendar estimate."
        # R-57 (D3): bleeding while on a hormonal method is not a natural cycle, so only later periods are used.
        payload = payload.model_copy(update={"cycle_history": [item for item in payload.cycle_history if item.period_start > ended]})
        range_days = extract_features(payload, assess_reproductive_evidence(payload)).range_days
        if range_days is None:
            return None, too_little

    if range_days is None or range_days > parameters.max_interval_range_days_for_calendar:
        return None, "Her recorded cycle lengths vary more than the rule allows for a calendar estimate."
    next_period = analyse(payload.model_copy(update={"fertility": None}))
    if next_period.status is not AnalysisStatus.GENERATED or not next_period.predictions:
        return None, too_little
    candidate = next_period.predictions[0]
    inner = min((band for band in candidate.intervals if band.level is not None), key=lambda band: band.level or 1.0)
    luteal = parameters.luteal_phase_days
    spread = parameters.luteal_phase_spread_days
    return (
        OvulationEvidence(
            method=CALENDAR_ID,
            estimate=candidate.predicted_date - timedelta(days=luteal),
            spread_days=spread,
            evidence_ids=tuple(candidate.evidence_record_ids),
            lower=inner.lower - timedelta(days=luteal + spread),
            upper=inner.upper - timedelta(days=luteal - spread),
        ),
        None,
    )


def _fuse(evidence: list[OvulationEvidence]) -> tuple[date, date, date, dict[str, float], bool]:
    """Point, band and weights from one or two methods. Narrower stated bands count more; a conflict widens the band."""

    if len(evidence) == 1:
        only = evidence[0]
        lower, upper = only.band
        return only.estimate, lower, upper, {only.method: 1.0}, False

    raw = {item.method: 1.0 / ((((item.band[1] - item.band[0]).days) / 2.0 + WEIGHT_FLOOR_DAYS) ** 2) for item in evidence}
    total = sum(raw.values())
    weights = {method: value / total for method, value in raw.items()}
    reference = min(item.estimate for item in evidence)
    point_offset = sum(weights[item.method] * (item.estimate - reference).days for item in evidence)
    point = reference + timedelta(days=int(point_offset + 0.5))
    lower = min(item.band[0] for item in evidence)
    upper = max(item.band[1] for item in evidence)
    first, second = evidence
    conflict = abs((first.estimate - second.estimate).days) > first.spread_days + second.spread_days
    return point, lower, upper, weights, conflict


def analyse_fertility(payload: ReproductiveIntelligenceInput) -> ReproductiveIntelligenceOutput:
    parameters = payload.fertility
    if parameters is None:
        raise ValueError("Fertility parameters are required.")

    assessment = assess_reproductive_evidence(payload)

    if payload.context.ongoing_pregnancy:
        return build_output(
            payload, assessment, AnalysisStatus.NOT_APPLICABLE,
            abstention=[AbstentionReason.PREGNANCY_ONGOING],
            limitations=["Estimates are paused while a pregnancy is recorded as ongoing."],
        )

    # R-57 (D1, D2): no estimate while a hormonal method is recorded, whatever readings there are.
    if HORMONAL_METHODS.intersection(payload.context.active_contraception):
        return build_output(
            payload, assessment, AnalysisStatus.NOT_APPLICABLE,
            abstention=[AbstentionReason.HORMONAL_CONTRACEPTION],
            limitations=["Estimates are paused while hormonal contraception is recorded as in use, or as stopped on an unknown date."],
        )

    features = extract_features(payload, assessment)
    quality = data_quality_of(features)
    flags: list[ContextFlag] = []
    if not features.accepted_cycles or features.latest_start is None:
        return build_output(
            payload, assessment, AnalysisStatus.INSUFFICIENT_DATA,
            abstention=[AbstentionReason.NO_USABLE_HISTORY], quality=quality,
            limitations=["No usable period records were available."],
        )
    elapsed = features.days_since_latest_start or 0
    if elapsed > STALE_HISTORY_DAYS:
        return build_output(
            payload, assessment, AnalysisStatus.INSUFFICIENT_DATA,
            abstention=[AbstentionReason.STALE_HISTORY], quality=quality,
            limitations=["The latest recorded period is more than a year old."],
        )

    cycle_start = features.latest_start
    accepted_observations = set(assessment.accepted_observation_ids)
    ended = payload.context.hormonal_contraception_ended_on
    # R-57: readings taken while on a hormonal method do not count.
    readings_from = cycle_start if ended is None else max(cycle_start, ended + timedelta(days=1))
    readings = daily_temperatures(payload.observations, accepted_observations, readings_from, payload.analysis_date)
    bbt = detect_bbt_shift(readings, parameters)
    lh, positives = first_lh_surge(payload.observations, accepted_observations, readings_from, payload.analysis_date, parameters)
    observed = [item for item in (bbt, lh) if item is not None]

    limitations: list[str] = []
    evidence = observed
    if not observed:
        calendar, why_not = _calendar_evidence(payload, parameters, features.range_days)
        if calendar is None:
            return build_output(
                payload, assessment, AnalysisStatus.INSUFFICIENT_DATA,
                abstention=[AbstentionReason.NO_OVULATION_EVIDENCE],
                quality=quality.model_copy(update={"bbt_reading_count": len(readings), "lh_positive_count": positives}),
                limitations=[why_not or "No basis for an ovulation estimate was found.",
                             "A temperature shift or a positive ovulation test in this cycle would give one."],
            )
        evidence = [calendar]
        flags.append(ContextFlag.CALENDAR_ONLY)
        limitations.append("Calendar estimate only: no temperature shift or positive ovulation test is recorded yet in this cycle.")

    point, lower, upper, weights, conflict = _fuse(evidence)
    if bbt is not None:
        flags.append(ContextFlag.BBT_SHIFT_USED)
    if lh is not None:
        flags.append(ContextFlag.LH_SURGE_USED)
    if conflict:
        flags.append(ContextFlag.CONFLICTING_EVIDENCE)
        limitations.append("The temperature shift and the ovulation test point to different days; the band covers both.")
    if features.unverified_share:
        flags.append(ContextFlag.UNVERIFIED_RECORDS_USED)
        limitations.append("Some of the period records used are unverified.")
    limitations.extend(
        [
            "The bands are the rule's stated spread for each method; no coverage is claimed for them.",
            "Temperature shifts and ovulation tests show ovulation only after it has begun; earlier in the cycle the estimate is from the calendar.",
            "This is an estimate, not a confirmed event and not clinical advice.",
        ]
    )

    before = parameters.fertile_days_before_ovulation
    after = parameters.fertile_days_after_ovulation
    floor = cycle_start

    def band(low: date, high: date) -> list[IntervalBand]:
        return [IntervalBand(level=None, lower=max(low, floor), upper=max(high, floor))]

    evidence_ids = list(dict.fromkeys([features.accepted_cycles[-1].id, *[i for item in evidence for i in item.evidence_ids]]))
    contributions = [
        ModelContribution(model_id=item.method, model_version="1.0.0", weight=weights[item.method], backtest_points=0)
        for item in evidence
    ]
    flags_sorted = sorted(set(flags), key=lambda flag: flag.value)
    window_start = max(point - timedelta(days=before), floor)
    window_end = point + timedelta(days=after)

    def candidate(kind: PredictionType, day: date, bands: list[IntervalBand], explanation: str) -> PredictionCandidate:
        return PredictionCandidate(
            type=kind,
            predicted_date=day,
            confidence=None,
            intervals=bands,
            calibration_basis=CalibrationBasis.RULE_SPREAD,
            model_contributions=contributions,
            context_flags=flags_sorted,
            disclaimers=list(DISCLAIMERS),
            evidence_record_ids=evidence_ids,
            explanation=explanation,
            limitations=limitations,
            algorithm_version=FERTILITY_ENGINE_VERSION,
        )

    predictions = [
        candidate(
            PredictionType.OVULATION, max(point, floor), band(lower, upper),
            "Estimated from her own temperature shift and ovulation test where recorded, otherwise from the calendar, "
            "using the approved rule's parameters.",
        ),
        candidate(
            PredictionType.FERTILE_WINDOW_START, window_start, band(lower - timedelta(days=before), upper - timedelta(days=before)),
            "The start of the fertile window: the estimated ovulation date less the rule's days before ovulation.",
        ),
        candidate(
            PredictionType.FERTILE_WINDOW_END, window_end, band(lower + timedelta(days=after), upper + timedelta(days=after)),
            "The end of the fertile window: the estimated ovulation date plus the rule's days after ovulation.",
        ),
    ]
    return build_output(
        payload, assessment, AnalysisStatus.GENERATED,
        predictions=predictions,
        quality=quality.model_copy(update={"bbt_reading_count": len(readings), "lh_positive_count": positives}),
        flags=flags, limitations=limitations,
    )


__all__ = ["FERTILITY_ENGINE_VERSION", "analyse_fertility"]
