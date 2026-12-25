"""Runs the tests of one ``cxi-analyses/1`` request with the methods (M11.3 stage C). Stateless; nothing is stored."""

from __future__ import annotations

from statistics import median

from app.cross_condition import methods
from app.cross_condition.contracts import (
    CONTRACT,
    AnalysesInput,
    AnalysesOutput,
    BaselineResult,
    BaselineTest,
    ExposureResult,
    ExposureTest,
    FrequencyResult,
    FrequencyTest,
    PairResult,
    PairTest,
    SeriesResult,
    SeriesTest,
)


def _number(value) -> float | None:
    return None if value is None else float(value)


def _frequency(test: FrequencyTest) -> FrequencyResult:
    found = methods.frequency(test.counts)
    if found is None:
        return FrequencyResult(id=test.id, kind="frequency", status="NOT_ENOUGH_DATA", periods=0, total=None, periods_with_any=None, mean=None, median=None, minimum=None, maximum=None)
    return FrequencyResult(
        id=test.id, kind="frequency", status="COMPUTED", periods=found.periods, total=found.total, periods_with_any=found.periods_with_any,
        mean=float(found.mean), median=found.median, minimum=found.minimum, maximum=found.maximum,
    )


def _series(test: SeriesTest) -> SeriesResult:
    values = test.values
    count = len(values)
    if count < 2:
        return SeriesResult(id=test.id, kind="series", status="NOT_ENOUGH_DATA", points=count, first=None, last=None, minimum=None, maximum=None, median=None, earlier_median=None, later_median=None)
    half = count // 2
    return SeriesResult(
        id=test.id, kind="series", status="COMPUTED", points=count, first=values[0], last=values[-1], minimum=min(values), maximum=max(values),
        median=float(median(values)), earlier_median=float(median(values[:half])), later_median=float(median(values[count - half:])),
    )


def _pair(test: PairTest) -> PairResult:
    if len(test.first) != len(test.second):
        raise ValueError("the two series must pair up")
    count = len(test.first)
    if count > methods.MAX_SERIES:
        return PairResult(id=test.id, kind="pair", status="TOO_LARGE", pairs=count, tau=None)
    # the strength only: no test, no p-value and no interval for anything over time (D12)
    tau = methods.kendall_tau(test.first, test.second) if count >= max(test.min_pairs, 3) else None
    return PairResult(id=test.id, kind="pair", status="NOT_ENOUGH_DATA" if tau is None else "COMPUTED", pairs=count, tau=tau)


def _baseline(test: BaselineTest) -> BaselineResult:
    found = methods.personal_baseline(
        test.history, test.recent, spread_multiple=test.spread_multiple, min_spread=test.min_spread,
        min_history=test.min_history, min_recent=test.min_recent,
    )
    computed = found.verdict is not methods.Verdict.NOT_ENOUGH_DATA
    return BaselineResult(
        id=test.id, kind="baseline", status="COMPUTED" if computed else "NOT_ENOUGH_DATA", usual=found.usual, spread=found.spread,
        threshold=found.threshold, recent_median=found.recent_median, positions=[item.value for item in found.positions],
    )


def run(payload: AnalysesInput) -> AnalysesOutput:
    identifiers = [test.id for test in payload.tests]
    if len(set(identifiers)) != len(identifiers):
        raise ValueError("test identifiers must be unique")
    exposure = [test for test in payload.tests if isinstance(test, ExposureTest)]
    tested = [
        methods.against_exposure(t.days_with_event_in, t.days_with_event, t.days_in, t.days, alpha=t.alpha, min_events=t.min_events)
        for t in exposure
    ]
    # several tests in one run are judged together (D5)
    judged = dict(zip((t.id for t in exposure), methods.corrected(tested, [t.alpha for t in exposure]), strict=True))

    def result(test):
        if isinstance(test, ExposureTest):
            found = judged[test.id]
            low, high = found.interval if found.interval else (None, None)
            return ExposureResult(
                id=test.id, kind="exposure", verdict=found.verdict.value, observed=_number(found.observed), expected=_number(found.expected),
                p_value=_number(found.p_value), interval_low=_number(low), interval_high=_number(high),
            )
        if isinstance(test, FrequencyTest):
            return _frequency(test)
        if isinstance(test, SeriesTest):
            return _series(test)
        if isinstance(test, PairTest):
            return _pair(test)
        return _baseline(test)

    return AnalysesOutput(contract=CONTRACT, results=[result(test) for test in payload.tests])
