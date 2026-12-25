"""Evaluation of the ovulation and fertile-window estimates against simulated women with known truth (M7.2, REP-040)."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import timedelta
from statistics import fmean

from app.reproductive.contracts.inputs import (
    FertilityParameters,
    ReproductiveIntelligenceInput,
)
from app.reproductive.contracts.outputs import AnalysisStatus, PredictionType
from app.reproductive.evaluation.fertility_simulator import (
    ARCHETYPES,
    MATCHED_PARAMETERS,
    FertilityArchetype,
    simulate_fertile_woman,
)
from app.reproductive.fertility.engine import analyse_fertility

#: Days from true ovulation to the analysis date: negative is before it (no evidence yet), positive is after.
DELTAS = (-6, -2, 1, 3, 6)
FIRST_EVALUATED_CYCLE = 4        # three completed cycles of history before the evaluated one


@dataclass
class FertilityResult:
    archetype: str
    cases: int = 0
    abstained: int = 0
    errors: list[int] = field(default_factory=list)
    window_hits: int = 0
    band_hits: int = 0
    window_widths: list[int] = field(default_factory=list)
    band_widths: list[int] = field(default_factory=list)
    methods: dict[str, int] = field(default_factory=dict)

    def summary(self) -> dict[str, float | int | str | None]:
        absolute = [abs(value) for value in self.errors]
        answered = len(absolute)

        def share(limit: int) -> float | None:
            return sum(1 for value in absolute if value <= limit) / answered if answered else None

        return {
            "archetype": self.archetype,
            "cases": self.cases,
            "abstention_rate": self.abstained / self.cases if self.cases else None,
            "mae_days": fmean(absolute) if absolute else None,
            "bias_days": fmean(self.errors) if self.errors else None,
            "within_1": share(1),
            "within_2": share(2),
            "window_contains_truth": self.window_hits / answered if answered else None,
            "band_contains_truth": self.band_hits / answered if answered else None,
            "mean_window_days": fmean(self.window_widths) if self.window_widths else None,
            "mean_band_days": fmean(self.band_widths) if self.band_widths else None,
            "calendar_only_share": self.methods.get("fertility_calendar", 0) / answered if answered else None,
        }


def _case(woman, cycle_index: int, delta: int, parameters: FertilityParameters) -> ReproductiveIntelligenceInput:
    truth = woman.ovulations[cycle_index]
    today = truth + timedelta(days=delta)
    cycles = []
    for number, start in enumerate(woman.starts[: cycle_index + 1]):
        record = {"id": f"c{number}", "period_start": start.isoformat(), "source": "USER_ENTERED", "verification": "USER_CONFIRMED"}
        end = start + timedelta(days=4)
        if end <= today:
            record["period_end"] = end.isoformat()
        cycles.append(record)
    observations = [
        {"id": f"t{number}", "type": "BASAL_BODY_TEMPERATURE", "observed_on": day.isoformat(), "numeric_value": f"{value:.2f}",
         "temperature_unit": "CELSIUS", "source": "DEVICE_IMPORTED", "verification": "UNVERIFIED"}
        for number, (day, value) in enumerate(woman.temperatures) if day <= today and day >= woman.starts[max(0, cycle_index - 1)]
    ] + [
        {"id": f"l{number}", "type": "OVULATION_TEST", "observed_on": day.isoformat(), "value_code": "POSITIVE" if positive else "NEGATIVE",
         "source": "USER_ENTERED", "verification": "UNVERIFIED"}
        for number, (day, positive) in enumerate(woman.tests) if day <= today and day >= woman.starts[max(0, cycle_index - 1)]
    ]
    return ReproductiveIntelligenceInput.model_validate(
        {"analysis_date": today.isoformat(), "cycle_history": cycles, "observations": observations, "fertility": parameters.model_dump()}
    )


def evaluate_fertility_archetype(
    archetype: FertilityArchetype,
    women: int,
    seed: int,
    parameters: FertilityParameters = MATCHED_PARAMETERS,
    deltas: Sequence[int] = DELTAS,
) -> FertilityResult:
    result = FertilityResult(archetype=archetype.name)
    for number in range(women):
        woman = simulate_fertile_woman(archetype, seed * 1_000_003 + number)
        for cycle_index in range(FIRST_EVALUATED_CYCLE, len(woman.starts)):
            truth = woman.ovulations[cycle_index]
            for delta in deltas:
                output = analyse_fertility(_case(woman, cycle_index, delta, parameters))
                result.cases += 1
                if output.status is not AnalysisStatus.GENERATED:
                    result.abstained += 1
                    continue
                by_type = {item.type: item for item in output.predictions}
                ovulation = by_type[PredictionType.OVULATION]
                start = by_type[PredictionType.FERTILE_WINDOW_START].predicted_date
                end = by_type[PredictionType.FERTILE_WINDOW_END].predicted_date
                band = ovulation.intervals[0]
                result.errors.append((ovulation.predicted_date - truth).days)
                result.window_hits += int(start <= truth <= end)
                result.band_hits += int(band.lower <= truth <= band.upper)
                result.window_widths.append((end - start).days + 1)
                result.band_widths.append((band.upper - band.lower).days + 1)
                for contribution in ovulation.model_contributions:
                    result.methods[contribution.model_id] = result.methods.get(contribution.model_id, 0) + 1
    return result


def run_fertility_evaluation(women: int = 40, seed: int = 20261206, parameters: FertilityParameters = MATCHED_PARAMETERS) -> list[dict]:
    return [evaluate_fertility_archetype(a, women, seed, parameters).summary() for a in ARCHETYPES]
