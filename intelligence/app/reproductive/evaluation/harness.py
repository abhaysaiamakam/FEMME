"""Evaluation harness: how the engine does against simulated women with known next-period dates.

For each simulated woman and each history size, the engine sees only the earlier records, as it would for a
real user, with an analysis date somewhere inside the current cycle; the truth is the next true period start.
The same cases are scored against three baselines so the engine's value over simpler methods is measured.
"""

from __future__ import annotations

import itertools
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import timedelta
from random import Random
from statistics import fmean, median

from app.reproductive.contracts.inputs import ReproductiveIntelligenceInput
from app.reproductive.contracts.outputs import AnalysisStatus
from app.reproductive.evaluation.simulator import ARCHETYPES, Archetype, simulate_woman
from app.reproductive.prediction.engine import analyse

HISTORY_SIZES = (4, 6, 9, 14, 20)   # number of true cycle starts the woman has behind her


@dataclass
class ArchetypeResult:
    archetype: str
    predictable: bool
    cases: int = 0
    abstained: int = 0
    errors: list[float] = field(default_factory=list)          # signed: predicted - actual, in days
    naive_last: list[float] = field(default_factory=list)
    naive_mean: list[float] = field(default_factory=list)
    old_median: list[float] = field(default_factory=list)
    hit80: int = 0
    hit90: int = 0
    width80: list[int] = field(default_factory=list)
    width90: list[int] = field(default_factory=list)
    wide_abstain_ok: int = 0   # abstentions on cases whose truth the baselines also missed by more than 5 days

    @property
    def answered(self) -> int:
        return self.cases - self.abstained

    def summary(self) -> dict[str, float | int | str | bool | None]:
        absolute = [abs(value) for value in self.errors]

        def share(limit: int) -> float | None:
            return (sum(1 for value in absolute if value <= limit) / len(absolute)) if absolute else None

        engine_mae = fmean(absolute) if absolute else None
        naive_mae = fmean(abs(v) for v in self.naive_last) if self.naive_last else None
        mean_mae = fmean(abs(v) for v in self.naive_mean) if self.naive_mean else None
        old_mae = fmean(abs(v) for v in self.old_median) if self.old_median else None

        def skill(reference: float | None) -> float | None:
            return None if engine_mae is None or not reference else 1.0 - engine_mae / reference

        return {
            "archetype": self.archetype,
            "predictable": self.predictable,
            "cases": self.cases,
            "abstention_rate": (self.abstained / self.cases) if self.cases else None,
            "mae_days": engine_mae,
            "median_abs_error_days": float(median(absolute)) if absolute else None,
            "bias_days": fmean(self.errors) if self.errors else None,
            "within_1": share(1),
            "within_2": share(2),
            "within_3": share(3),
            "naive_last_mae_days": naive_mae,
            "naive_mean_mae_days": mean_mae,
            "old_median_mae_days": old_mae,
            "skill_vs_naive_last": skill(naive_mae),
            "skill_vs_naive_mean": skill(mean_mae),
            "skill_vs_old_median": skill(old_mae),
            "coverage_80": (self.hit80 / len(absolute)) if absolute else None,
            "coverage_90": (self.hit90 / len(absolute)) if absolute else None,
            "mean_width_80_days": fmean(self.width80) if self.width80 else None,
            "mean_width_90_days": fmean(self.width90) if self.width90 else None,
        }


def evaluate_archetype(
    archetype: Archetype,
    women: int,
    seed: int,
    history_sizes: Sequence[int] = HISTORY_SIZES,
) -> ArchetypeResult:
    result = ArchetypeResult(archetype=archetype.name, predictable=archetype.predictable)
    for number in range(women):
        woman_seed = seed * 1_000_003 + number
        woman = simulate_woman(archetype, woman_seed)
        chooser = Random(woman_seed ^ 0x5EED)
        for size in history_sizes:
            last_index = size - 1
            if last_index + 1 >= len(woman.true_starts):
                continue
            truth = woman.true_starts[last_index + 1]
            truth_interval = (truth - woman.true_starts[last_index]).days
            today = woman.true_starts[last_index] + timedelta(days=chooser.randint(1, max(1, truth_interval - 1)))
            records = woman.history(last_index, today)
            payload = ReproductiveIntelligenceInput.model_validate(
                {"analysis_date": today.isoformat(), "cycle_history": records}
            )
            output = analyse(payload)
            result.cases += 1

            if output.status != AnalysisStatus.GENERATED:
                result.abstained += 1
                continue

            prediction = output.predictions[0]
            result.errors.append((prediction.predicted_date - truth).days)
            bands = {band.level: band for band in prediction.intervals}
            band80, band90 = bands[0.8], bands[0.9]
            result.hit80 += int(band80.lower <= truth <= band80.upper)
            result.hit90 += int(band90.lower <= truth <= band90.upper)
            result.width80.append((band80.upper - band80.lower).days)
            result.width90.append((band90.upper - band90.lower).days)

            starts = [date.fromisoformat(record["period_start"]) for record in records]
            intervals = [(b - a).days for a, b in itertools.pairwise(starts) if (b - a).days > 0]
            latest = max(starts)
            if intervals:
                result.naive_last.append((latest + timedelta(days=intervals[-1]) - truth).days)
                result.naive_mean.append((latest + timedelta(days=round(fmean(intervals))) - truth).days)
                result.old_median.append((latest + timedelta(days=round(median(intervals[-6:]))) - truth).days)
    return result


def run_evaluation(
    women_per_archetype: int = 60,
    seed: int = 20261206,
    archetypes: Sequence[Archetype] = ARCHETYPES,
) -> list[dict[str, float | int | str | bool | None]]:
    return [evaluate_archetype(a, women_per_archetype, seed).summary() for a in archetypes]


from datetime import date
