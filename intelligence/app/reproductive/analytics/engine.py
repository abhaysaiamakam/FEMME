"""Descriptive cycle analytics and pattern detection (M7.3 stage A).

Pure and deterministic: no clock (the analysis date is an input), no randomness, no I/O, standard library only.
Intervals, exclusions and set-aside logic are the existing, tested ones (`evidence.assessment`,
`prediction.features`): there is one implementation of the cycle logic, and the analytics read it.

Nothing here is a clinical judgement. Statistics describe her own recorded history; "short" and "long" mean short
or long *for her* (relative to her own median and spread, with stated engineering parameters); and the variability
flag exists only when a reviewed rule supplies its threshold.
"""

from __future__ import annotations

import itertools
from collections import Counter, defaultdict
from datetime import date
from math import sqrt
from statistics import fmean, median

from app.reproductive.analytics.contracts import (
    ANALYTICS_ENGINE_VERSION,
    AnalyticsDataQuality,
    AnalyticsStatus,
    CycleAnalyticsInput,
    CycleAnalyticsOutput,
    CycleState,
    FlagStatus,
    HistoryRow,
    LimitationCode,
    PatternExclusion,
    PatternKind,
    PatternParameters,
    PatternResult,
    PatternsOutput,
    PatternStatus,
    PatternTrace,
    Trend,
    TrendDirection,
    TrendSeries,
    VariabilityFlag,
    VariabilityWindow,
)
from app.reproductive.analytics.exact_trend import mann_kendall_exact
from app.reproductive.contracts.inputs import (
    CycleHistoryRecord,
    ObservationType,
    ObservationValueCode,
    ReproductiveIntelligenceInput,
    VerificationStatus,
)
from app.reproductive.evidence.assessment import assess_reproductive_evidence
from app.reproductive.prediction.features import (
    CycleFeatures,
    IntervalPoint,
    detect_set_aside,
    extract_features,
    mad,
    theil_sen_slope,
)

# Engineering choices (not clinical rules). Stated in the output where they matter; each is exercised by tests and the
# evaluation harness.
TREND_WINDOW_CYCLES = 24          # the most recent accepted cycles considered for a trend
MIN_TREND_POINTS = 6              # fewer than this and no trend is claimed
TREND_ALPHA = 0.05                # "clear" means the exact p-value is at most this (owner decision 2026-12-06 after the stage A measurement)
VARIABILITY_WINDOWS = (("LAST_6", 6), ("LAST_12", 12), ("LAST_24", 24), ("ALL", None))
MIN_VARIABILITY_INTERVALS = 2

PATTERN_WINDOW_CYCLES = 8         # recent intervals examined for recurring short or long cycles
PATTERN_MIN_OCCURRENCES = 3       # occurrences needed in that window
PATTERN_BAND_MAD_MULTIPLE = 2.0   # her usual range is her median plus or minus this many scaled MADs ...
PATTERN_BAND_FLOOR_DAYS = 3       # ... and never narrower than this many days
PATTERN_MIN_INTERVALS = 6         # intervals needed before any cycle-length pattern is assessed
SPOTTING_WINDOW_DAYS = 5          # width of the cycle-day window in which spotting must recur
SPOTTING_MIN_CYCLES = 4           # cycles whose spotting must fall in that window
MAD_SCALE = 1.4826

SPOTTING_TYPES = (ObservationType.SPOTTING, ObservationType.INTERMENSTRUAL_BLEEDING)


def _core_input(payload: CycleAnalyticsInput) -> ReproductiveIntelligenceInput:
    # The fields were validated when the analytics request was; no second validation (the date validators take text).
    return ReproductiveIntelligenceInput.model_construct(
        schema_version="1.0",
        analysis_date=payload.analysis_date,
        cycle_history=payload.cycle_history,
        observations=payload.observations,
        context=payload.context,
        fertility=None,
    )


def _intervals(features: CycleFeatures) -> tuple[list[IntervalPoint], list[IntervalPoint], list[IntervalPoint]]:
    """(every interval between accepted cycles, those used for statistics, those set aside).

    The next-period engine looks only at her last 24 intervals (cycles change over years). The analytics describe her
    whole history, so they take every interval and apply the same conservative set-aside rule to all of them.
    """

    points = [
        IntervalPoint(days=(later.period_start - earlier.period_start).days, from_record_id=earlier.id, to_record_id=later.id)
        for earlier, later in itertools.pairwise(features.accepted_cycles)
    ]
    points = [point for point in points if point.days > 0]
    aside = detect_set_aside(points)
    return points, [point for point in points if point not in aside], aside


def _period_length(record: CycleHistoryRecord) -> int | None:
    """Inclusive count of days, or None when there is no end or the end is before the start (an invalid record has no length)."""

    if record.period_end is None or record.period_end < record.period_start:
        return None
    return (record.period_end - record.period_start).days + 1


def _summary(values: list[int], label: str) -> VariabilityWindow:
    count = len(values)
    if count < MIN_VARIABILITY_INTERVALS:
        return VariabilityWindow(
            label=label, interval_count=count, median_days=None, mean_days=None, minimum_days=None,
            maximum_days=None, range_days=None, mad_days=None, standard_deviation_days=None,
            coefficient_of_variation=None,
        )
    mean = fmean(values)
    deviation = sqrt(sum((value - mean) ** 2 for value in values) / (count - 1))      # sample standard deviation
    return VariabilityWindow(
        label=label,
        interval_count=count,
        median_days=float(median(values)),
        mean_days=mean,
        minimum_days=min(values),
        maximum_days=max(values),
        range_days=max(values) - min(values),
        mad_days=mad(values),
        standard_deviation_days=deviation,
        coefficient_of_variation=(deviation / mean) if mean > 0 else None,
    )


def _trend(series: TrendSeries, values: list[int]) -> Trend:
    window = values[-TREND_WINDOW_CYCLES:]
    count = len(window)
    base = {"series": series, "alpha": TREND_ALPHA, "method": "THEIL_SEN_MANN_KENDALL_EXACT", "sample_size": count}
    if count < MIN_TREND_POINTS:
        return Trend(
            status=AnalyticsStatus.INSUFFICIENT_DATA, direction=None, slope_days_per_cycle=None,
            change_over_window_days=None, earlier_median_days=None, later_median_days=None, p_value=None, **base,
        )
    slope = theil_sen_slope(window)
    _, p_value = mann_kendall_exact(window)
    half = count // 2
    clear = float(p_value) <= TREND_ALPHA and slope != 0
    direction = TrendDirection.NO_CLEAR_TREND
    if clear:
        direction = TrendDirection.LENGTHENING if slope > 0 else TrendDirection.SHORTENING
    return Trend(
        status=AnalyticsStatus.GENERATED,
        direction=direction,
        slope_days_per_cycle=slope,
        change_over_window_days=slope * (count - 1),
        earlier_median_days=float(median(window[:half])),
        later_median_days=float(median(window[count - half:])),
        p_value=float(p_value),
        **base,
    )


def _history(payload: CycleAnalyticsInput, features: CycleFeatures, excluded: dict[str, object], aside: list[IntervalPoint]) -> list[HistoryRow]:
    kept = {record.id: index for index, record in enumerate(features.accepted_cycles)}
    set_aside_from = {point.from_record_id for point in aside}
    merged = set(features.merged_record_ids)
    recovered = set(features.recovered_record_ids)
    cycles = features.accepted_cycles
    observation_counts = Counter(
        item.cycle_record_id for item in payload.observations if item.cycle_record_id is not None
    )
    rows: list[HistoryRow] = []
    for record in sorted(payload.cycle_history, key=lambda item: (item.period_start, item.id)):
        interval: int | None = None
        position = kept.get(record.id)
        if position is not None and position + 1 < len(cycles):
            interval = (cycles[position + 1].period_start - record.period_start).days
        if record.id in merged:
            state, reason = CycleState.MERGED_AS_SAME_PERIOD, None
        elif record.id in kept:
            state, reason = CycleState.INCLUDED, None
        else:
            state, reason = CycleState.EXCLUDED, excluded.get(record.id)
        rows.append(HistoryRow(
            record_id=record.id,
            period_start=record.period_start,
            period_end=record.period_end,
            period_length_days=_period_length(record),
            state=state,
            exclusion_reason=reason,  # type: ignore[arg-type]
            interval_to_next_days=interval,
            interval_set_aside=record.id in set_aside_from and state is CycleState.INCLUDED,
            recovered_from_overlap=record.id in recovered,
            linked_observation_count=observation_counts.get(record.id, 0),
            source=record.source,
            verification=record.verification,
        ))
    return rows


def analyse_cycles(payload: CycleAnalyticsInput) -> CycleAnalyticsOutput:
    core = _core_input(payload)
    assessment = assess_reproductive_evidence(core)
    features = extract_features(core, assessment)
    excluded = {item.record_id: item.reason for item in assessment.excluded_records}

    every, used_points, aside = _intervals(features)
    history = _history(payload, features, excluded, aside)
    used = [point.days for point in used_points]
    cycles = features.accepted_cycles

    limitations: list[LimitationCode] = []
    if not cycles:
        limitations.append(LimitationCode.NO_USABLE_HISTORY)
    if features.recovered_record_ids or features.merged_record_ids:
        limitations.append(LimitationCode.OVERLAPPING_RECORDS_CONSOLIDATED)
    if aside:
        limitations.append(LimitationCode.PROBABLE_UNLOGGED_PERIOD_SET_ASIDE)
    if any(record.verification == VerificationStatus.UNVERIFIED for record in cycles):
        limitations.append(LimitationCode.UNVERIFIED_RECORDS_INCLUDED)

    windows = [_summary(used[-size:] if size else list(used), label) for label, size in VARIABILITY_WINDOWS]
    if len(used) < MIN_VARIABILITY_INTERVALS:
        limitations.append(LimitationCode.TOO_FEW_INTERVALS_FOR_VARIABILITY)

    rule = payload.variability_rule
    if rule is None:
        flag = VariabilityFlag(status=FlagStatus.FLAG_INACTIVE)
    elif len(used) < rule.window_cycles:                       # the rule's window is not yet full: no flag, never a partial one
        flag = VariabilityFlag(status=FlagStatus.INSUFFICIENT_DATA, window_cycles=rule.window_cycles, max_range_days=rule.max_range_days)
    else:
        recent = used[-rule.window_cycles:]
        observed = max(recent) - min(recent)
        flag = VariabilityFlag(
            status=FlagStatus.EVALUATED, exceeds_threshold=observed > rule.max_range_days,
            window_cycles=rule.window_cycles, max_range_days=rule.max_range_days, observed_range_days=observed,
        )

    period_lengths = [length for record in cycles if (length := _period_length(record)) is not None]
    if len(period_lengths) < len(cycles):
        limitations.append(LimitationCode.PERIOD_END_MISSING)
    trends = [_trend(TrendSeries.CYCLE_LENGTH, used), _trend(TrendSeries.PERIOD_LENGTH, period_lengths)]
    if trends[0].status is AnalyticsStatus.INSUFFICIENT_DATA:
        limitations.append(LimitationCode.TOO_FEW_INTERVALS_FOR_TREND)
    if trends[1].status is AnalyticsStatus.INSUFFICIENT_DATA and period_lengths:
        limitations.append(LimitationCode.TOO_FEW_PERIOD_LENGTHS_FOR_TREND)

    quality = AnalyticsDataQuality(
        accepted_cycle_count=len(cycles),
        interval_count=len(every),
        used_interval_count=len(used),
        set_aside_interval_count=len(aside),
        excluded_record_count=sum(1 for row in history if row.state is CycleState.EXCLUDED),
        merged_record_count=len(features.merged_record_ids),
        unverified_share=features.unverified_share,
        span_days=(cycles[-1].period_start - cycles[0].period_start).days if len(cycles) >= 2 else None,
        period_length_recorded_count=len(period_lengths),
    )
    return CycleAnalyticsOutput(
        status=AnalyticsStatus.GENERATED if cycles else AnalyticsStatus.INSUFFICIENT_DATA,
        analyzed_on=payload.analysis_date,
        algorithm_version=ANALYTICS_ENGINE_VERSION,
        history=history,
        variability=windows,
        variability_flag=flag,
        trends=trends,
        data_quality=quality,
        limitations=list(dict.fromkeys(limitations)),
    )


# ---- patterns (REP-036) --------------------------------------------------------------------------------------------

PATTERN_PARAMETERS = PatternParameters(
    window_cycles=PATTERN_WINDOW_CYCLES,
    min_occurrences=PATTERN_MIN_OCCURRENCES,
    band_mad_multiple=PATTERN_BAND_MAD_MULTIPLE,
    band_floor_days=PATTERN_BAND_FLOOR_DAYS,
    min_intervals=PATTERN_MIN_INTERVALS,
    spotting_window_days=SPOTTING_WINDOW_DAYS,
    spotting_min_cycles=SPOTTING_MIN_CYCLES,
)


def _rows(kind: PatternKind, count: str, units: list[tuple[str, ...]], record_type: str = "CYCLE") -> list[PatternTrace]:
    return [
        PatternTrace(kind=kind, record_type=record_type, record_id=record_id, count=count, unit=unit)
        for unit, ids in enumerate(units, start=1)
        for record_id in ids
    ]


def _length_patterns(features: CycleFeatures, trace: list[PatternTrace]) -> list[PatternResult]:
    kinds = (PatternKind.RECURRING_SHORT_CYCLES, PatternKind.RECURRING_LONG_CYCLES)
    _, used, _ = _intervals(features)
    if len(used) < PATTERN_MIN_INTERVALS:
        for kind in kinds:
            trace.extend(_rows(kind, "cyclesConsidered", [(p.from_record_id, p.to_record_id) for p in used]))
        return [
            PatternResult(kind=kind, status=PatternStatus.INSUFFICIENT_DATA, occurrences=0, cycles_considered=len(used))
            for kind in kinds
        ]
    days = [point.days for point in used[-TREND_WINDOW_CYCLES:]]       # her usual range comes from her recent history
    centre = float(median(days))
    half_width = max(PATTERN_BAND_MAD_MULTIPLE * MAD_SCALE * mad(days), float(PATTERN_BAND_FLOOR_DAYS))
    low, high = centre - half_width, centre + half_width
    recent = used[-PATTERN_WINDOW_CYCLES:]
    out: list[PatternResult] = []
    for kind in kinds:
        hits = [p for p in recent if (p.days < low if kind is PatternKind.RECURRING_SHORT_CYCLES else p.days > high)]
        present = len(hits) >= PATTERN_MIN_OCCURRENCES
        ids = list(dict.fromkeys(i for p in hits for i in (p.from_record_id, p.to_record_id))) if present else []
        trace.extend(_rows(kind, "cyclesConsidered", [(p.from_record_id, p.to_record_id) for p in recent]))
        trace.extend(_rows(kind, "occurrences", [(p.from_record_id, p.to_record_id) for p in hits]))
        trace.extend(_rows(kind, "evidenceRecords", [(i,) for i in ids]))
        out.append(PatternResult(
            kind=kind,
            status=PatternStatus.PRESENT if present else PatternStatus.NOT_PRESENT,
            occurrences=len(hits),
            cycles_considered=len(recent),
            usual_range_low_days=low,
            usual_range_high_days=high,
            evidence_record_ids=ids,
        ))
    return out


def _spotting_pattern(
    payload: CycleAnalyticsInput, features: CycleFeatures, accepted_observations: set[str], trace: list[PatternTrace]
) -> tuple[PatternResult, bool]:
    """Recurring spotting at similar days of the cycle. Returns the result and whether any cycle lacked an end date."""

    cycles = list(features.accepted_cycles)[-PATTERN_WINDOW_CYCLES:]
    missing_end = False
    kind = PatternKind.RECURRING_SPOTTING_TIMING
    trace.extend(_rows(kind, "cyclesConsidered", [(record.id,) for record in cycles]))
    if len(cycles) < SPOTTING_MIN_CYCLES:
        return PatternResult(kind=kind, status=PatternStatus.INSUFFICIENT_DATA, occurrences=0, cycles_considered=len(cycles)), False
    spans: list[tuple[CycleHistoryRecord, date, date | None]] = []
    for index, record in enumerate(cycles):
        following = cycles[index + 1].period_start if index + 1 < len(cycles) else None
        spans.append((record, record.period_start, following))
    events: dict[str, list[tuple[int, str]]] = defaultdict(list)           # cycle record id -> (cycle day, observation id)
    for item in payload.observations:
        if (
            item.id not in accepted_observations
            or item.type not in SPOTTING_TYPES
            or item.value_code in (ObservationValueCode.ABSENT, ObservationValueCode.NEGATIVE)
        ):
            continue
        for record, start, following in spans:
            if item.observed_on >= start and (following is None or item.observed_on < following):
                if record.period_end is None:
                    missing_end = True
                    break                                                   # cannot tell spotting from the period itself
                if item.observed_on <= record.period_end:
                    break                                                   # inside the recorded period: not intermenstrual
                events[record.id].append(((item.observed_on - start).days + 1, item.id))
                break
    best: tuple[int, int] | None = None                                    # (cycles with an event, first day of the window)
    best_start = 0
    candidate_days = sorted({day for items in events.values() for day, _ in items})
    for first in candidate_days:
        covering = sum(1 for items in events.values() if any(first <= day < first + SPOTTING_WINDOW_DAYS for day, _ in items))
        if best is None or covering > best[0]:
            best, best_start = (covering, first), first
    if best is not None:
        # in the order of her cycles, so that the order the observations arrived in changes nothing
        counted = [
            record.id for record, _, _ in spans
            if any(best_start <= day < best_start + SPOTTING_WINDOW_DAYS for day, _ in events.get(record.id, []))
        ]
        trace.extend(_rows(kind, "occurrences", [(rid,) for rid in counted]))
    if best is None or best[0] < SPOTTING_MIN_CYCLES:
        return PatternResult(kind=kind, status=PatternStatus.NOT_PRESENT, occurrences=best[0] if best else 0, cycles_considered=len(cycles)), missing_end
    record_ids = [rid for rid, items in events.items() if any(best_start <= day < best_start + SPOTTING_WINDOW_DAYS for day, _ in items)]
    observation_ids = sorted({oid for rid in record_ids for day, oid in events[rid] if best_start <= day < best_start + SPOTTING_WINDOW_DAYS})
    ordered_ids = [record.id for record, _, _ in spans if record.id in record_ids]
    trace.extend(_rows(kind, "evidenceRecords", [(rid,) for rid in ordered_ids]))
    trace.extend(_rows(kind, "evidenceObservations", [(oid,) for oid in observation_ids], "OBSERVATION"))
    return PatternResult(
        kind=kind, status=PatternStatus.PRESENT, occurrences=best[0], cycles_considered=len(cycles),
        cycle_day_from=best_start, cycle_day_to=best_start + SPOTTING_WINDOW_DAYS - 1,
        evidence_record_ids=ordered_ids, evidence_observation_ids=observation_ids,
    ), missing_end


def detect_patterns(payload: CycleAnalyticsInput) -> PatternsOutput:
    core = _core_input(payload)
    assessment = assess_reproductive_evidence(core)
    features = extract_features(core, assessment)
    trace: list[PatternTrace] = []
    results = _length_patterns(features, trace)
    spotting, missing_end = _spotting_pattern(payload, features, set(assessment.accepted_observation_ids), trace)
    results.append(spotting)
    limitations: list[LimitationCode] = []
    if not features.accepted_cycles:
        limitations.append(LimitationCode.NO_USABLE_HISTORY)
    if _intervals(features)[2]:
        limitations.append(LimitationCode.PROBABLE_UNLOGGED_PERIOD_SET_ASIDE)
    if missing_end:
        limitations.append(LimitationCode.PERIOD_END_MISSING)
    return PatternsOutput(
        status=AnalyticsStatus.GENERATED if features.accepted_cycles else AnalyticsStatus.INSUFFICIENT_DATA,
        analyzed_on=payload.analysis_date,
        algorithm_version=ANALYTICS_ENGINE_VERSION,
        parameters=PATTERN_PARAMETERS,
        results=results,
        trace=trace,
        excluded_records=[PatternExclusion(record_id=item.record_id, reason=item.reason.name) for item in sorted(assessment.excluded_records, key=lambda item: item.record_id)],
        limitations=limitations,
    )
