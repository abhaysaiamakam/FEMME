from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from enum import StrEnum
from math import isclose, isfinite
from typing import Protocol

from app.reproductive.contracts.inputs import (
    ReproductiveIntelligenceInput,
)
from app.reproductive.contracts.outputs import (
    CycleAnalysis,
    PredictionType,
)


class ModelStatus(StrEnum):
    AVAILABLE = "AVAILABLE"
    INSUFFICIENT_DATA = "INSUFFICIENT_DATA"
    NOT_TRAINED = "NOT_TRAINED"
    NOT_APPLICABLE = "NOT_APPLICABLE"


@dataclass(frozen=True)
class PredictionContext:
    """Authorized input evidence and its assessment for prediction."""

    payload: ReproductiveIntelligenceInput
    assessment: CycleAnalysis

    @property
    def analysis_date(self) -> date:
        return self.payload.analysis_date

    @property
    def accepted_cycle_ids(self) -> frozenset[str]:
        return frozenset(
            self.assessment.accepted_cycle_record_ids
        )

    @property
    def accepted_observation_ids(self) -> frozenset[str]:
        return frozenset(
            self.assessment.accepted_observation_ids
        )


@dataclass(frozen=True)
class PredictionEstimate:
    """Internal model estimate with optional uncertainty bounds."""

    type: PredictionType
    predicted_date: date
    evidence_record_ids: tuple[str, ...]
    explanation: str
    algorithm_version: str
    limitations: tuple[str, ...] = ()
    lower_bound: date | None = None
    upper_bound: date | None = None
    interval_level: float | None = None

    def __post_init__(self) -> None:
        if not self.evidence_record_ids:
            raise ValueError(
                "A prediction must reference supporting evidence."
            )

        if len(set(self.evidence_record_ids)) != len(
            self.evidence_record_ids
        ):
            raise ValueError(
                "Prediction evidence record IDs must be unique."
            )

        if self.lower_bound is not None and (
            self.lower_bound > self.predicted_date
        ):
            raise ValueError(
                "Lower prediction bound cannot exceed predicted date."
            )

        if self.upper_bound is not None and (
            self.upper_bound < self.predicted_date
        ):
            raise ValueError(
                "Upper prediction bound cannot precede predicted date."
            )

        if (
            self.lower_bound is not None
            and self.upper_bound is not None
            and self.lower_bound > self.upper_bound
        ):
            raise ValueError(
                "Lower prediction bound cannot exceed upper bound."
            )

        if self.interval_level is not None and not (
            0 < self.interval_level < 1
        ):
            raise ValueError(
                "Prediction interval level must be between 0 and 1."
            )

        if self.interval_level is not None and (
            self.lower_bound is None or self.upper_bound is None
        ):
            raise ValueError(
                "An interval level requires both interval bounds."
            )


@dataclass(frozen=True)
class CycleLengthProbability:
    """Empirical probability assigned to an observed cycle length."""

    cycle_length_days: int
    probability: float

    def __post_init__(self) -> None:
        if self.cycle_length_days <= 0:
            raise ValueError("Cycle length must be positive.")

        if not isfinite(self.probability) or not (
            0 < self.probability <= 1
        ):
            raise ValueError(
                "Probability must be finite and greater than 0, "
                "and no greater than 1."
            )


@dataclass(frozen=True)
class ModelResult:
    """Execution result returned by an individual prediction model."""

    model_name: str
    model_version: str
    status: ModelStatus
    predictions: tuple[PredictionEstimate, ...] = ()
    limitations: tuple[str, ...] = ()
    cycle_length_distribution: tuple[
        CycleLengthProbability, ...
    ] = ()

    def __post_init__(self) -> None:
        if self.status != ModelStatus.AVAILABLE and (
            self.predictions or self.cycle_length_distribution
        ):
            raise ValueError(
                "Unavailable models must not return predictions "
                "or probability distributions."
            )

        if self.cycle_length_distribution:
            lengths = [
                item.cycle_length_days
                for item in self.cycle_length_distribution
            ]

            if len(lengths) != len(set(lengths)):
                raise ValueError(
                    "Cycle-length distribution cannot contain "
                    "duplicate values."
                )

            total_probability = sum(
                item.probability
                for item in self.cycle_length_distribution
            )

            if not isclose(
                total_probability,
                1.0,
                rel_tol=1e-9,
                abs_tol=1e-9,
            ):
                raise ValueError(
                    "Cycle-length probabilities must sum to 1."
                )


class PredictionModel(Protocol):
    """Common interface for statistical, probabilistic and ML models."""

    @property
    def name(self) -> str:
        ...

    @property
    def version(self) -> str:
        ...

    def predict(self, context: PredictionContext) -> ModelResult:
        ...
