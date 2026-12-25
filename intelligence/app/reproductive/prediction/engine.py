"""The reproductive prediction engine (M7.2, stage A): one request in, one analysis out.

Pure and deterministic: no clock (the analysis date is an input), no randomness, no network, no state.
Order of work: context check, evidence assessment, features, abstention checks, fused forecast, calibrated
uncertainty, conditioning on the days already elapsed, output with its evidence, limits and backtest.
"""

from __future__ import annotations

from datetime import date, timedelta
from math import floor
from statistics import median

from app.reproductive.contracts.inputs import (
    HORMONAL_METHODS,
    ReproductiveIntelligenceInput,
)
from app.reproductive.contracts.outputs import (
    AbstentionReason,
    AnalysisStatus,
    BacktestSummary,
    ContextFlag,
    CycleAnalysis,
    DataQuality,
    DisclaimerCode,
    IntervalBand,
    ModelContribution,
    PredictionCandidate,
    PredictionType,
    ReproductiveIntelligenceOutput,
)
from app.reproductive.evidence.assessment import assess_reproductive_evidence
from app.reproductive.prediction.backtest import mean_absolute_error, rolling_origin
from app.reproductive.prediction.calibration import (
    calibration_basis,
    conditional_distribution,
    conformal_band,
    leave_one_out_residuals,
)
from app.reproductive.prediction.features import (
    STALE_HISTORY_DAYS,
    CycleFeatures,
    extract_features,
)
from app.reproductive.prediction.forecasters import NAIVE_BASELINE
from app.reproductive.prediction.fusion import fused_forecast, fused_rolling

ENGINE_VERSION = "reproductive-engine-1.0.0"
MINIMUM_INTERVALS = 3                     # engineering floor kept from the baseline (REP-030), not clinical
MIN_ROLLING_RESIDUALS = 9                 # the least for an 80% band that needs no widening; fewer: leave-one-out
BAND_LEVELS = (0.8, 0.9)
MIN_SURVIVOR_MASS = 0.02                  # less of her predictive distribution than this lies beyond today
CONFIDENCE_MIN_TRIALS = 5
COVERAGE_LEVEL = 0.8

DISCLAIMERS = [DisclaimerCode.ESTIMATE_NOT_GUARANTEE, DisclaimerCode.NOT_CONTRACEPTION]


def build_output(
    payload: ReproductiveIntelligenceInput,
    assessment: CycleAnalysis,
    status: AnalysisStatus,
    *,
    predictions: list[PredictionCandidate] | None = None,
    abstention: list[AbstentionReason] | None = None,
    quality: DataQuality | None = None,
    backtest: BacktestSummary | None = None,
    flags: list[ContextFlag] | None = None,
    limitations: list[str] | None = None,
    version: str = ENGINE_VERSION,
) -> ReproductiveIntelligenceOutput:
    return ReproductiveIntelligenceOutput(
        status=status,
        analyzed_on=payload.analysis_date,
        cycle_analysis=assessment,
        predictions=predictions or [],
        abstention_reasons=abstention or [],
        data_quality=quality,
        backtest=backtest,
        context_flags=sorted(set(flags or []), key=lambda flag: flag.value),
        disclaimers=list(DISCLAIMERS),
        limitations=limitations or [],
        algorithm_version=version,
    )


def data_quality_of(features: CycleFeatures) -> DataQuality:
    return DataQuality(
        accepted_interval_count=len(features.all_intervals),
        used_interval_count=len(features.used_intervals),
        set_aside_interval_count=len(features.set_aside_intervals),
        days_since_last_period_start=features.days_since_latest_start,
        interval_median_days=features.median_days,
        interval_mad_days=features.mad_days,
        interval_range_days=features.range_days,
        unverified_share=features.unverified_share,
        recovered_record_ids=list(features.recovered_record_ids),
        merged_record_ids=list(features.merged_record_ids),
    )


def _round_half_up(value: float) -> int:
    return floor(value + 0.5)


def analyse(payload: ReproductiveIntelligenceInput) -> ReproductiveIntelligenceOutput:
    assessment = assess_reproductive_evidence(payload)

    # DD-016 interim (M7.2 D8): an ongoing pregnancy suppresses predictions. Codes only, no clinical wording.
    if payload.context.ongoing_pregnancy:
        return build_output(
            payload,
            assessment,
            AnalysisStatus.NOT_APPLICABLE,
            abstention=[AbstentionReason.PREGNANCY_ONGOING],
            limitations=["Cycle predictions are paused while a pregnancy is recorded as ongoing."],
        )

    features = extract_features(payload, assessment)
    quality = data_quality_of(features)
    flags: list[ContextFlag] = []
    limitations: list[str] = []

    if HORMONAL_METHODS.intersection(payload.context.active_contraception):
        flags.append(ContextFlag.HORMONAL_CONTRACEPTION_ACTIVE)

    if not features.accepted_cycles:
        return build_output(
            payload, assessment, AnalysisStatus.INSUFFICIENT_DATA,
            abstention=[AbstentionReason.NO_USABLE_HISTORY], quality=quality, flags=flags,
            limitations=["No usable period records were available."],
        )

    if len(features.used_intervals) < MINIMUM_INTERVALS:
        limitations.append(
            "At least four accepted period start dates, producing three usable intervals, are required "
            "for a next-period estimate."
        )
        if features.set_aside_intervals:
            flags.append(ContextFlag.PROBABLE_MISSED_LOGS)
        return build_output(
            payload, assessment, AnalysisStatus.INSUFFICIENT_DATA,
            abstention=[AbstentionReason.INSUFFICIENT_INTERVALS], quality=quality, flags=flags,
            limitations=limitations,
        )

    elapsed = features.days_since_latest_start
    assert elapsed is not None and features.latest_start is not None
    if elapsed > STALE_HISTORY_DAYS:
        return build_output(
            payload, assessment, AnalysisStatus.INSUFFICIENT_DATA,
            abstention=[AbstentionReason.STALE_HISTORY], quality=quality, flags=flags,
            limitations=["The latest recorded period is more than a year old; an estimate from it would mislead."],
        )

    series = features.used_days
    fused = fused_forecast(series)
    assert fused is not None

    rolling = fused_rolling(series)
    naive_points = {point.index: point for point in rolling_origin(NAIVE_BASELINE, series)}
    paired_naive = [naive_points[point.index] for point in rolling if point.index in naive_points]
    fused_mae = mean_absolute_error(rolling)
    naive_mae = mean_absolute_error(paired_naive)
    skill = None if (fused_mae is None or not naive_mae) else 1.0 - fused_mae / naive_mae

    # Interval hits: each point is judged with a band calibrated on the residuals before it.
    hits = trials = 0
    for position in range(1, len(rolling)):
        earlier = [point.residual for point in rolling[:position]]
        band = conformal_band(earlier, COVERAGE_LEVEL)
        if band.widened:
            continue   # a widened band proves nothing about calibration
        point = rolling[position]
        trials += 1
        if point.forecast + band.lower_offset <= point.actual <= point.forecast + band.upper_offset:
            hits += 1

    backtest = BacktestSummary(
        points=len(rolling),
        mean_absolute_error_days=fused_mae,
        naive_last_interval_error_days=naive_mae,
        skill_vs_naive=skill,
        interval_hits=hits,
        interval_trials=trials,
    )

    # Residuals for calibration: her fused rolling residuals when there are enough, otherwise leave-one-out.
    residuals = [point.residual for point in rolling]
    basis_residuals = residuals if len(residuals) >= MIN_ROLLING_RESIDUALS else leave_one_out_residuals(series)

    sample = [fused.value_days + residual for residual in basis_residuals]
    point_days = fused.value_days
    overdue = fused.value_days <= elapsed + 0.5   # today is at or past the central estimate
    widened = False
    lower_upper: dict[float, tuple[int, int]] = {}

    if overdue:
        # Today is already past some of what her history allows: condition her predictive distribution on
        # "the period has not started yet" instead of repeating the unconditional estimate.
        flags.append(ContextFlag.PERIOD_OVERDUE)
        conditional = conditional_distribution(sample, elapsed)
        if conditional.survivor_mass < MIN_SURVIVOR_MASS:
            return build_output(
                payload, assessment, AnalysisStatus.INSUFFICIENT_DATA,
                abstention=[AbstentionReason.OVERDUE_BEYOND_HISTORY], quality=quality, backtest=backtest,
                flags=flags,
                limitations=[
                    ("The period is later than her recorded history makes plausible, so no estimate is "
                    "supported by it.")
                ],
            )
        point_days = conditional.median_days
        for level in BAND_LEVELS:
            tail = (1.0 - level) / 2.0
            lower_upper[level] = (int(conditional.quantile(tail)), int(conditional.quantile(1.0 - tail)))
        widened = len(basis_residuals) < MIN_ROLLING_RESIDUALS
    else:
        for level in BAND_LEVELS:
            band = conformal_band(basis_residuals, level)
            widened = widened or band.widened
            lower_upper[level] = (
                _round_half_up(point_days + band.lower_offset),
                _round_half_up(point_days + band.upper_offset),
            )

    basis = calibration_basis(len(residuals), widened, MIN_ROLLING_RESIDUALS)
    if widened:
        flags.append(ContextFlag.SMALL_SAMPLE_WIDENED)

    predicted_days = max(_round_half_up(point_days), elapsed + 1)
    predicted = features.latest_start + timedelta(days=predicted_days)
    interval_bands: list[IntervalBand] = []
    for level in BAND_LEVELS:
        low, high = lower_upper[level]
        lower_days = min(max(low, elapsed + 1), predicted_days)
        upper_days = max(high, predicted_days)
        interval_bands.append(
            IntervalBand(
                level=level,
                lower=features.latest_start + timedelta(days=lower_days),
                upper=features.latest_start + timedelta(days=upper_days),
            )
        )

    # An estimate whose 80% band is as wide as her typical cycle says nothing: withhold it, with the reason.
    typical = features.median_days or float(median(series))
    inner = interval_bands[0]
    if (inner.upper - inner.lower).days >= typical:
        return build_output(
            payload, assessment, AnalysisStatus.INSUFFICIENT_DATA,
            abstention=[AbstentionReason.SPREAD_TOO_WIDE], quality=quality, backtest=backtest, flags=flags,
            limitations=[
                ("Her recorded cycles vary so much that an estimate would be as wide as a whole cycle and "
                "would not help.")
            ],
        )

    if features.recovered_record_ids or features.merged_record_ids:
        flags.append(ContextFlag.OVERLAPPING_RECORDS_CONSOLIDATED)
        count = len(features.recovered_record_ids) + len(features.merged_record_ids)
        limitations.append(
            f"{count} period record(s) started within a few days of another record and were treated as the same "
            "period logged twice; the earliest was kept. This is an assumption, not a fact."
        )
    if features.set_aside_intervals:
        flags.append(ContextFlag.PROBABLE_MISSED_LOGS)
        limitations.append(
            f"{len(features.set_aside_intervals)} interval(s) close to double her usual length were treated as "
            "containing an unlogged period and set aside. This is an assumption, not a fact."
        )
    if features.drift_detected:
        flags.append(ContextFlag.DRIFT_DETECTED)
        limitations.append("Her recent cycles are changing length; the estimate follows the recent trend cautiously.")
    if features.unverified_share:
        flags.append(ContextFlag.UNVERIFIED_RECORDS_USED)
        limitations.append("Some of the period records used are unverified.")
    if widened:
        limitations.append("There is little history to calibrate the uncertainty on, so the intervals are widened.")
    if fused.used_fallback:
        limitations.append(
            "A very simple baseline (her last interval or her average) predicted her earlier cycles better than "
            "her median did, so it was given weight; more elaborate methods did not help on her history."
        )
    if "PERIOD_OVERDUE" in {flag.value for flag in flags}:
        limitations.append(
            "The period is later than the central estimate; the estimate was updated for the days already elapsed."
        )
    limitations.append(
        "The backtest describes how this method would have predicted her earlier cycles, not how it will "
        "predict the next one."
    )
    limitations.append("This is a statistical estimate from her own records, not a confirmed event and not clinical advice.")

    candidate = PredictionCandidate(
        type=PredictionType.NEXT_PERIOD,
        predicted_date=predicted,
        confidence=(hits / trials) if trials >= CONFIDENCE_MIN_TRIALS else None,
        intervals=interval_bands,
        calibration_basis=basis,
        model_contributions=[
            ModelContribution(
                model_id=item.model_id,
                model_version=item.version,
                weight=item.weight,
                forecast_interval_days=item.forecast_days,
                backtest_mean_absolute_error_days=item.backtest_mae_days,
                backtest_points=item.backtest_points,
            )
            for item in fused.contributions
        ],
        context_flags=sorted(set(flags), key=lambda flag: flag.value),
        disclaimers=list(DISCLAIMERS),
        evidence_record_ids=list(features.evidence_record_ids),
        explanation=(
            "Estimated from the latest period start and a forecast of the next start-to-start interval, "
            "combining methods by how well each would have predicted her earlier cycles, with intervals "
            "calibrated on her own past errors."
        ),
        limitations=limitations,
        algorithm_version=ENGINE_VERSION,
    )
    return build_output(
        payload, assessment, AnalysisStatus.GENERATED,
        predictions=[candidate], quality=quality, backtest=backtest, flags=flags, limitations=limitations,
    )


__all__ = ["ENGINE_VERSION", "analyse", "date"]
