from __future__ import annotations

from app.reproductive.contracts.outputs import PredictionType
from app.reproductive.prediction.models.base import (
    ModelResult,
    ModelStatus,
    PredictionContext,
    PredictionEstimate,
)
from app.reproductive.prediction.policy import (
    calculate_next_period_date,
    evaluate_prediction_eligibility,
)


class StatisticalPredictionModel:
    """Personalized statistical baseline for next-period estimation."""

    @property
    def name(self) -> str:
        return "personalized_statistical_baseline"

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
                        "The estimated next-period date is not after "
                        "the analysis date. A current prediction cannot "
                        "be generated from this historical snapshot."
                    ),
                ),
            )

        limitations = list(eligibility.limitations)

        limitations.append(
            "This is a statistical calendar estimate, not a confirmed "
            "menstrual event or a clinically validated prediction."
        )

        estimate = PredictionEstimate(
            type=PredictionType.NEXT_PERIOD,
            predicted_date=predicted_date,
            evidence_record_ids=eligibility.selected_cycle_ids,
            explanation=(
                "Estimated from the latest accepted period start date "
                "and the median of the most recent accepted "
                "start-to-start cycle intervals."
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
        )
