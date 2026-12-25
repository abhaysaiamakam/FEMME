from __future__ import annotations

from collections import Counter

from app.reproductive.contracts.outputs import PredictionType
from app.reproductive.prediction.models.base import (
    CycleLengthProbability,
    ModelResult,
    ModelStatus,
    PredictionContext,
    PredictionEstimate,
)
from app.reproductive.prediction.policy import (
    calculate_next_period_date,
    evaluate_prediction_eligibility,
)

MINIMUM_INTERVALS_FOR_EMPIRICAL_DISTRIBUTION = 6


class EmpiricalProbabilisticModel:
    """
    Empirical predictive distribution based on recent individual
    cycle-length observations.

    Probabilities represent historical empirical frequencies.
    They are not yet calibrated probabilities of future outcomes.
    """

    @property
    def name(self) -> str:
        return "personalized_empirical_probabilistic"

    @property
    def version(self) -> str:
        return "1.0.0"

    def predict(self, context: PredictionContext) -> ModelResult:
        eligibility = evaluate_prediction_eligibility(
            context.payload,
            context.assessment,
        )

        if not eligibility.eligible:
            return ModelResult(
                model_name=self.name,
                model_version=self.version,
                status=ModelStatus.INSUFFICIENT_DATA,
                limitations=eligibility.limitations,
            )

        intervals = eligibility.selected_intervals_days

        if len(intervals) < MINIMUM_INTERVALS_FOR_EMPIRICAL_DISTRIBUTION:
            return ModelResult(
                model_name=self.name,
                model_version=self.version,
                status=ModelStatus.INSUFFICIENT_DATA,
                limitations=(
                    (
                        "The empirical probabilistic model requires at "
                        "least six accepted recent cycle intervals. "
                        "The statistical baseline may still be available."
                    ),
                    (
                        "This minimum is an engineering requirement for "
                        "this initial model, not a clinical guideline."
                    ),
                ),
            )

        accepted_ids = context.accepted_cycle_ids

        accepted_cycles = sorted(
            (
                record
                for record in context.payload.cycle_history
                if record.id in accepted_ids
            ),
            key=lambda record: (record.period_start, record.id),
        )

        if not accepted_cycles or eligibility.median_interval_days is None:
            return ModelResult(
                model_name=self.name,
                model_version=self.version,
                status=ModelStatus.INSUFFICIENT_DATA,
                limitations=(
                    "No usable accepted cycle history was available.",
                ),
            )

        latest_cycle = accepted_cycles[-1]

        predicted_date = calculate_next_period_date(
            latest_cycle.period_start,
            eligibility.median_interval_days,
        )

        if predicted_date <= context.analysis_date:
            return ModelResult(
                model_name=self.name,
                model_version=self.version,
                status=ModelStatus.NOT_APPLICABLE,
                limitations=(
                    (
                        "The estimated next-period date is not after the "
                        "analysis date. A current prediction cannot be "
                        "generated from this historical snapshot."
                    ),
                ),
            )

        frequencies = Counter(intervals)
        total = len(intervals)

        distribution = tuple(
            CycleLengthProbability(
                cycle_length_days=cycle_length,
                probability=count / total,
            )
            for cycle_length, count in sorted(frequencies.items())
        )

        limitations = list(eligibility.limitations)
        limitations.extend(
            [
                (
                    "Probabilities represent empirical frequencies in "
                    "the selected historical intervals, not calibrated "
                    "probabilities of future cycle lengths."
                ),
                (
                    "The distribution is based on a small personal "
                    "history and may not represent future variability."
                ),
                (
                    "Independent historical backtesting and probability "
                    "calibration are required before clinical use."
                ),
            ]
        )

        estimate = PredictionEstimate(
            type=PredictionType.NEXT_PERIOD,
            predicted_date=predicted_date,
            evidence_record_ids=eligibility.selected_cycle_ids,
            explanation=(
                "The central next-period estimate uses the median "
                "of recent accepted cycle intervals. The accompanying "
                "empirical distribution describes the observed "
                "frequency of those interval lengths."
            ),
            algorithm_version=self.version,
            limitations=tuple(limitations),
        )

        return ModelResult(
            model_name=self.name,
            model_version=self.version,
            status=ModelStatus.AVAILABLE,
            predictions=(estimate,),
            limitations=tuple(limitations),
            cycle_length_distribution=distribution,
        )
