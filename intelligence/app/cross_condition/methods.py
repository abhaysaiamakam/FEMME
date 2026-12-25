"""Frequency, window-against-exposure, trend and two-group comparisons (stage A; CXI-023 to CXI-026), correlation, personal
baseline, rule-named anomalies and correction for several tests (stage B; CXI-027 to CXI-029). M11.3, INT-003.

Exact arithmetic with integers and fractions, and no dependency. The one exception is a correlation where both series have
repeated values, and the interval of a correlation: those use a **fixed seed**, so the same data still gives the same answer
on every machine. **Every threshold is an argument** (significance level, minimum sample): they come from the approved
relationship and this module has no default for any of them. The sizes it refuses are only limits on computing cost.

Nothing here knows what the numbers are about. A verdict is a code, never a sentence, and never says why: a difference is
not a cause, and no clear difference rules nothing out.
"""

from __future__ import annotations

from collections.abc import Iterator, Sequence
from dataclasses import dataclass, replace
from enum import Enum
from fractions import Fraction
from math import comb, sqrt
from random import Random
from statistics import median

from app.reproductive.analytics.exact_trend import mann_kendall_exact
from app.reproductive.prediction.features import theil_sen_slope

# Limits on computing cost, not on meaning: each keeps one method to about a second or less (measured in stage A).
MAX_BINOMIAL_N = 4000
MAX_FISHER_N = 4000
MAX_GROUP = 60
MAX_SERIES = 120  # ten years of months
MAX_PAIRS = 60
# Fixed, so that a seeded result can be repeated; changing any of them changes results and so the method version.
SEED = 20261212
PERMUTATIONS = 4999
RESAMPLES = 1000
# Clopper-Pearson bounds are found to 1/2**16.
INTERVAL_STEPS = 16


class Verdict(str, Enum):
    MORE_THAN_EXPECTED = "MORE_THAN_EXPECTED"
    LESS_THAN_EXPECTED = "LESS_THAN_EXPECTED"
    HIGHER = "HIGHER"
    LOWER = "LOWER"
    INCREASING = "INCREASING"
    DECREASING = "DECREASING"
    NO_CLEAR_DIFFERENCE = "NO_CLEAR_DIFFERENCE"
    NO_CLEAR_CHANGE = "NO_CLEAR_CHANGE"
    NOT_ENOUGH_DATA = "NOT_ENOUGH_DATA"
    POSITIVE_ASSOCIATION = "POSITIVE_ASSOCIATION"
    NEGATIVE_ASSOCIATION = "NEGATIVE_ASSOCIATION"
    NO_CLEAR_ASSOCIATION = "NO_CLEAR_ASSOCIATION"
    ABOVE_HER_USUAL = "ABOVE_HER_USUAL"
    BELOW_HER_USUAL = "BELOW_HER_USUAL"
    WITHIN_HER_USUAL = "WITHIN_HER_USUAL"
    # more than the exact method is allowed to compute: the caller narrows the period; it is not a shortage of data
    TOO_LARGE = "TOO_LARGE"


Interval = tuple[Fraction, Fraction]


@dataclass(frozen=True)
class Frequency:
    periods: int
    total: int
    periods_with_any: int
    mean: Fraction
    median: float
    minimum: int
    maximum: int


@dataclass(frozen=True)
class Proportion:
    verdict: Verdict
    observed: Fraction | None
    expected: Fraction | None
    p_value: Fraction | None
    interval: Interval | None


@dataclass(frozen=True)
class Trend:
    verdict: Verdict
    points: int
    slope: float | None
    p_value: Fraction | None


@dataclass(frozen=True)
class Groups:
    verdict: Verdict
    first: Fraction | None
    second: Fraction | None
    difference: Fraction | None
    ratio: Fraction | None
    p_value: Fraction | None
    first_interval: Interval | None
    second_interval: Interval | None


@dataclass(frozen=True)
class Shift:
    verdict: Verdict
    first_median: float | None
    second_median: float | None
    shift: float | None
    superiority: Fraction | None
    p_value: Fraction | None
    interval: tuple[float, float] | None


def _level(alpha: float | str | Fraction) -> Fraction:
    level = Fraction(str(alpha)) if isinstance(alpha, float) else Fraction(alpha)
    if not 0 < level < 1:
        raise ValueError("the significance level must be between 0 and 1")
    return level


def _count(name: str, value: int) -> None:
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ValueError(f"{name} must be a whole number of at least 0")


def _minimum(name: str, value: int) -> None:
    if isinstance(value, bool) or not isinstance(value, int) or value < 1:
        raise ValueError(f"{name} must be a whole number of at least 1")


def frequency(counts: Sequence[int]) -> Frequency | None:
    """Counts per observed period (cycle or month), zeros included. None when there is no period: there is no rate."""

    for value in counts:
        _count("a count", value)
    if not counts:
        return None
    return Frequency(
        periods=len(counts),
        total=sum(counts),
        periods_with_any=sum(1 for value in counts if value),
        mean=Fraction(sum(counts), len(counts)),
        median=float(median(counts)),
        minimum=min(counts),
        maximum=max(counts),
    )


def _weights(n: int, a: int, b: int) -> Iterator[int]:
    """C(n,k) a^k b^(n-k) for k = 0..n, as integers, each from the one before."""

    if a == 0:
        yield b**n
        yield from (0 for _ in range(n))
        return
    if b == 0:
        yield from (0 for _ in range(n))
        yield a**n
        return
    weight = b**n
    for k in range(n + 1):
        yield weight
        if k < n:
            weight = weight * (n - k) * a // ((k + 1) * b)


def binomial_two_sided(successes: int, n: int, p: Fraction) -> Fraction:
    """The probability of every outcome no more likely than the one observed, when the true share is `p`."""

    a, total = p.numerator, p.denominator
    weights = list(_weights(n, a, total - a))
    observed = weights[successes]
    return Fraction(sum(weight for weight in weights if weight <= observed), total**n)


def _lower_tail(k: int, n: int, m: int, scale: int) -> int:
    """scale^n * P(X <= k) for a share of m/scale."""

    total = 0
    for index, weight in enumerate(_weights(n, m, scale - m)):
        if index > k:
            break
        total += weight
    return total


def clopper_pearson(successes: int, n: int, alpha: Fraction) -> Interval:
    """The exact interval for a share, each bound rounded outwards to 1/2**16."""

    scale = 1 << INTERVAL_STEPS
    whole = scale**n
    half = alpha / 2

    def search(test) -> tuple[int, int]:
        low, high = 0, scale
        while high - low > 1:
            middle = (low + high) // 2
            if test(middle):
                high = middle
            else:
                low = middle
        return low, high

    lower = Fraction(0)
    if successes > 0:
        # the smallest share at which "this many or more" is no longer too unlikely
        low, _ = search(lambda m: whole - _lower_tail(successes - 1, n, m, scale) > half * whole)
        lower = Fraction(low, scale)
    upper = Fraction(1)
    if successes < n:
        _, high = search(lambda m: _lower_tail(successes, n, m, scale) < half * whole)
        upper = Fraction(high, scale)
    return lower, upper


def against_exposure(
    days_with_event_in: int, days_with_event: int, days_in: int, days: int, *, alpha: float | str | Fraction, min_events: int
) -> Proportion:
    """Of the days with an event, the share inside a window or phase, against the share of observed days inside it.

    Counted in **days**, so that several entries on one day are one. It assumes the event days fall independently of each
    other. **Events that last several days break that assumption badly**: in stage A simulation with no real pattern,
    three-day runs gave a false alarm about one time in five at a stated 0.05. What the caller counts is decided in stage C.
    """

    for name, value in (("event days inside", days_with_event_in), ("event days", days_with_event), ("days inside", days_in), ("days", days)):
        _count(name, value)
    _minimum("the minimum number of events", min_events)
    level = _level(alpha)
    if days_with_event_in > days_with_event or days_in > days or days_with_event_in > days_in or days_with_event - days_with_event_in > days - days_in:
        raise ValueError("the counts contradict each other")
    nothing = Proportion(Verdict.NOT_ENOUGH_DATA, None, None, None, None)
    # with no days inside the window, or none outside it, there is nothing to compare with
    if days_with_event > MAX_BINOMIAL_N:
        return Proportion(Verdict.TOO_LARGE, None, None, None, None)
    if days_with_event < min_events or days_in == 0 or days_in == days:
        return nothing
    observed = Fraction(days_with_event_in, days_with_event)
    expected = Fraction(days_in, days)
    p_value = binomial_two_sided(days_with_event_in, days_with_event, expected)
    verdict = Verdict.NO_CLEAR_DIFFERENCE
    if p_value <= level and observed != expected:
        verdict = Verdict.MORE_THAN_EXPECTED if observed > expected else Verdict.LESS_THAN_EXPECTED
    return Proportion(verdict, observed, expected, p_value, clopper_pearson(days_with_event_in, days_with_event, level))


def trend(values: Sequence[int | float], *, alpha: float | str | Fraction, min_points: int) -> Trend:
    """Theil-Sen slope per step and the exact Mann-Kendall test, over values in time order."""

    _minimum("the minimum number of points", min_points)
    level = _level(alpha)
    series = list(values)
    if len(series) > MAX_SERIES:
        return Trend(Verdict.TOO_LARGE, len(series), None, None)
    if len(series) < max(min_points, 2):
        return Trend(Verdict.NOT_ENOUGH_DATA, len(series), None, None)
    slope = theil_sen_slope(series)
    _, p_value = mann_kendall_exact(series)
    verdict = Verdict.NO_CLEAR_CHANGE
    if p_value <= level and slope != 0:
        verdict = Verdict.INCREASING if slope > 0 else Verdict.DECREASING
    return Trend(verdict, len(series), slope, p_value)


def fisher_two_sided(first_yes: int, first_n: int, second_yes: int, second_n: int) -> Fraction:
    """Fisher's exact test: every table with the same margins that is no more likely than the one observed."""

    yes, total = first_yes + second_yes, first_n + second_n

    def ways(k: int) -> int:
        return comb(first_n, k) * comb(second_n, yes - k)

    observed = ways(first_yes)
    lowest, highest = max(0, yes - second_n), min(yes, first_n)
    extreme = sum(weight for weight in (ways(k) for k in range(lowest, highest + 1)) if weight <= observed)
    return Fraction(extreme, comb(total, yes))


def compare_shares(
    first_yes: int, first_n: int, second_yes: int, second_n: int, *, alpha: float | str | Fraction, min_per_group: int
) -> Groups:
    """Two shares (for example event days before and after a date): exact test, difference, ratio and an interval each."""

    for name, value in (("yes in the first", first_yes), ("the first group", first_n), ("yes in the second", second_yes), ("the second group", second_n)):
        _count(name, value)
    _minimum("the minimum group size", min_per_group)
    level = _level(alpha)
    if first_yes > first_n or second_yes > second_n:
        raise ValueError("the counts contradict each other")
    if first_n + second_n > MAX_FISHER_N:
        return Groups(Verdict.TOO_LARGE, None, None, None, None, None, None, None)
    if min(first_n, second_n) < min_per_group:
        return Groups(Verdict.NOT_ENOUGH_DATA, None, None, None, None, None, None, None)
    first, second = Fraction(first_yes, first_n), Fraction(second_yes, second_n)
    p_value = fisher_two_sided(first_yes, first_n, second_yes, second_n)
    verdict = Verdict.NO_CLEAR_DIFFERENCE
    if p_value <= level and first != second:
        verdict = Verdict.HIGHER if second > first else Verdict.LOWER
    return Groups(
        verdict, first, second, second - first, second / first if first else None, p_value,
        clopper_pearson(first_yes, first_n, level), clopper_pearson(second_yes, second_n, level),
    )


def _rank_sum_counts(doubled_ranks: Sequence[int], size: int) -> dict[int, int]:
    """How many ways each total of `size` of these (doubled, so whole) ranks arises."""

    ways: list[dict[int, int]] = [{0: 1}] + [{} for _ in range(size)]
    for rank in doubled_ranks:
        for chosen in range(size, 0, -1):
            for total, count in ways[chosen - 1].items():
                ways[chosen][total + rank] = ways[chosen].get(total + rank, 0) + count
    return ways[size]


def mann_whitney_two_sided(first: Sequence[float], second: Sequence[float]) -> Fraction:
    """The exact Wilcoxon rank-sum test, ties given their shared rank."""

    pooled = sorted([*first, *second])
    # the doubled mid-rank of a value: (first position + last position), positions counted from 1
    position: dict[float, list[int]] = {}
    for index, value in enumerate(pooled, start=1):
        position.setdefault(value, []).append(index)
    doubled = {value: at[0] + at[-1] for value, at in position.items()}
    ranks = [doubled[value] for value in pooled]
    observed = sum(doubled[value] for value in first)
    centre = len(first) * (len(pooled) + 1)
    counts = _rank_sum_counts(ranks, len(first))
    extreme = sum(count for total, count in counts.items() if abs(total - centre) >= abs(observed - centre))
    return Fraction(extreme, comb(len(pooled), len(first)))


def _shift_interval(differences: Sequence[float], n: int, m: int, alpha: Fraction) -> tuple[float, float] | None:
    """The distribution-free interval for the shift, from the exact null distribution without ties; None when the groups
    are too small for any interval at this level."""

    counts = _rank_sum_counts([2 * rank for rank in range(1, n + m + 1)], n)
    total = comb(n + m, n)
    lowest = n * (n + 1)
    cumulative, critical = 0, -1
    for u in range(n * m + 1):
        cumulative += counts.get(lowest + 2 * u, 0)
        if Fraction(cumulative, total) > alpha / 2:
            break
        critical = u
    if critical < 0:
        return None
    return differences[critical], differences[len(differences) - 1 - critical]


def compare_values(
    first: Sequence[float], second: Sequence[float], *, alpha: float | str | Fraction, min_per_group: int
) -> Shift:
    """Two sets of values: exact rank-sum test, the median of all pairwise differences (second minus first), the share of
    pairs in which the second is larger (ties half), and an interval for the difference."""

    _minimum("the minimum group size", min_per_group)
    level = _level(alpha)
    if max(len(first), len(second)) > MAX_GROUP:
        return Shift(Verdict.TOO_LARGE, None, None, None, None, None, None)
    if min(len(first), len(second)) < min_per_group or not first or not second:
        return Shift(Verdict.NOT_ENOUGH_DATA, None, None, None, None, None, None)
    differences = sorted(b - a for a in first for b in second)
    larger = sum(2 if b > a else 1 if b == a else 0 for a in first for b in second)
    superiority = Fraction(larger, 2 * len(first) * len(second))
    p_value = mann_whitney_two_sided(first, second)
    verdict = Verdict.NO_CLEAR_DIFFERENCE
    if p_value <= level and superiority != Fraction(1, 2):
        verdict = Verdict.HIGHER if superiority > Fraction(1, 2) else Verdict.LOWER
    return Shift(
        verdict, float(median(first)), float(median(second)), float(median(differences)), superiority, p_value,
        _shift_interval(differences, len(first), len(second), level),
    )


@dataclass(frozen=True)
class Correlation:
    verdict: Verdict
    pairs: int
    tau: float | None
    p_value: Fraction | None
    interval: tuple[float, float] | None
    # how the p-value was found: EXACT, or SEEDED_PERMUTATION when both series have repeated values
    method: str | None


@dataclass(frozen=True)
class Baseline:
    verdict: Verdict
    history: int
    recent: int
    usual: float | None
    spread: float | None
    threshold: float | None
    recent_median: float | None
    # one position per recent value, in the order given
    positions: tuple[Verdict, ...]


@dataclass(frozen=True)
class Flag:
    index: int
    position: Verdict
    rule: str


def _sign(value: float) -> int:
    return (value > 0) - (value < 0)


def _score(xs: Sequence[float], ys: Sequence[float]) -> int:
    """Pairs that move the same way minus pairs that move opposite ways; a tie in either counts in neither."""

    return sum(
        _sign(xs[j] - xs[i]) * _sign(ys[j] - ys[i]) for i in range(len(xs)) for j in range(i + 1, len(xs))
    )


def _tau(xs: Sequence[float], ys: Sequence[float]) -> float | None:
    """Kendall's tau-b; None when a series never changes, because there is then nothing to relate."""

    pairs = len(xs) * (len(xs) - 1) // 2

    def untied(values: Sequence[float]) -> int:
        groups: dict[float, int] = {}
        for value in values:
            groups[value] = groups.get(value, 0) + 1
        return pairs - sum(size * (size - 1) // 2 for size in groups.values())

    left, right = untied(xs), untied(ys)
    return _score(xs, ys) / sqrt(left * right) if left and right else None


def kendall_tau(first: Sequence[float], second: Sequence[float]) -> float | None:
    """The strength of the relation alone, with no test: what may be said about two series over time (owner D12)."""

    if len(first) != len(second):
        raise ValueError("the two series must pair up")
    return _tau(list(first), list(second))


def _below(rng: Random, n: int) -> int:
    """A position from 0 to n-1, using only `random()`, whose sequence Python keeps the same between versions."""

    return int(rng.random() * n)


def _association_p(xs: list[float], ys: list[float]) -> tuple[Fraction, str]:
    # with no repeats in one series the exact distribution is the Mann-Kendall one over the other, in its order
    for first, second in ((xs, ys), (ys, xs)):
        if len(set(first)) == len(first):
            ordered = [value for _, value in sorted(zip(first, second, strict=True))]
            return mann_kendall_exact(ordered)[1], "EXACT"
    observed = abs(_score(xs, ys))
    rng = Random(SEED)
    shuffled = list(ys)
    extreme = 0
    for _ in range(PERMUTATIONS):
        for i in range(len(shuffled) - 1, 0, -1):
            j = _below(rng, i + 1)
            shuffled[i], shuffled[j] = shuffled[j], shuffled[i]
        extreme += abs(_score(xs, shuffled)) >= observed
    # the observed arrangement counts as one of them, so the value is never zero
    return Fraction(extreme + 1, PERMUTATIONS + 1), "SEEDED_PERMUTATION"


def _bootstrap_interval(xs: list[float], ys: list[float], alpha: Fraction) -> tuple[float, float] | None:
    rng = Random(SEED + 1)
    n = len(xs)
    taus: list[float] = []
    for _ in range(RESAMPLES):
        picks = [_below(rng, n) for _ in range(n)]
        value = _tau([xs[i] for i in picks], [ys[i] for i in picks])
        if value is not None:
            taus.append(value)
    if not taus:
        return None
    taus.sort()
    cut = int(alpha / 2 * len(taus))
    return taus[cut], taus[len(taus) - 1 - cut]


def correlation(
    first: Sequence[float], second: Sequence[float], *, alpha: float | str | Fraction, min_pairs: int
) -> Correlation:
    """Kendall's tau-b between two series of paired values, with a test and a percentile interval. It assumes the pairs are
    independent of each other; values that drift together over time break that, and the caller must say so."""

    _minimum("the minimum number of pairs", min_pairs)
    level = _level(alpha)
    if len(first) != len(second):
        raise ValueError("the two series must pair up")
    n = len(first)
    if n > MAX_PAIRS:
        return Correlation(Verdict.TOO_LARGE, n, None, None, None, None)
    # sorted, so that the order the pairs arrive in cannot change a seeded result
    pairs = sorted(zip(first, second, strict=True))
    xs, ys = [x for x, _ in pairs], [y for _, y in pairs]
    tau = _tau(xs, ys) if n >= max(min_pairs, 3) else None
    if tau is None:
        return Correlation(Verdict.NOT_ENOUGH_DATA, n, None, None, None, None)
    p_value, method = _association_p(xs, ys)
    verdict = Verdict.NO_CLEAR_ASSOCIATION
    if p_value <= level and tau != 0:
        verdict = Verdict.POSITIVE_ASSOCIATION if tau > 0 else Verdict.NEGATIVE_ASSOCIATION
    return Correlation(verdict, n, tau, p_value, _bootstrap_interval(xs, ys, level), method)


def personal_baseline(
    history: Sequence[float],
    recent: Sequence[float],
    *,
    spread_multiple: float,
    min_spread: float,
    min_history: int,
    min_recent: int,
) -> Baseline:
    """Recent values against her own earlier ones: the median, and a band of `spread_multiple` times the median absolute
    deviation around it, never narrower than `min_spread` each side (both from the relationship, in the value's own unit).
    "Usual" means usual **for her**, not healthy."""

    _minimum("the minimum history", min_history)
    _minimum("the minimum number of recent values", min_recent)
    if not spread_multiple > 0 or not min_spread >= 0:
        raise ValueError("the spread multiple must be above 0 and the minimum spread at least 0")
    if len(history) < min_history or len(recent) < min_recent or not history or not recent:
        return Baseline(Verdict.NOT_ENOUGH_DATA, len(history), len(recent), None, None, None, None, ())
    usual = float(median(history))
    spread = float(median([abs(value - usual) for value in history]))
    threshold = max(spread_multiple * spread, float(min_spread))

    def position(value: float) -> Verdict:
        if value - usual > threshold:
            return Verdict.ABOVE_HER_USUAL
        if usual - value > threshold:
            return Verdict.BELOW_HER_USUAL
        return Verdict.WITHIN_HER_USUAL

    middle = float(median(recent))
    return Baseline(
        position(middle), len(history), len(recent), usual, spread, threshold, middle,
        tuple(position(value) for value in recent),
    )


def anomalies(baseline: Baseline, *, rule: str) -> tuple[Flag, ...]:
    """The recent values outside her usual band, each naming the rule that says so. No model and no diagnosis."""

    if not rule:
        raise ValueError("an anomaly flag must name its rule")
    return tuple(
        Flag(index, position, rule)
        for index, position in enumerate(baseline.positions)
        if position is not Verdict.WITHIN_HER_USUAL
    )


Tested = Proportion | Trend | Groups | Shift | Correlation

_UNCLEAR = {
    Verdict.MORE_THAN_EXPECTED: Verdict.NO_CLEAR_DIFFERENCE,
    Verdict.LESS_THAN_EXPECTED: Verdict.NO_CLEAR_DIFFERENCE,
    Verdict.HIGHER: Verdict.NO_CLEAR_DIFFERENCE,
    Verdict.LOWER: Verdict.NO_CLEAR_DIFFERENCE,
    Verdict.INCREASING: Verdict.NO_CLEAR_CHANGE,
    Verdict.DECREASING: Verdict.NO_CLEAR_CHANGE,
    Verdict.POSITIVE_ASSOCIATION: Verdict.NO_CLEAR_ASSOCIATION,
    Verdict.NEGATIVE_ASSOCIATION: Verdict.NO_CLEAR_ASSOCIATION,
}


def holm_adjusted(p_values: Sequence[Fraction]) -> list[Fraction]:
    """Holm's step-down adjustment: the k-th smallest of m is multiplied by (m - k + 1), never below the one before."""

    order = sorted(range(len(p_values)), key=lambda i: p_values[i])
    adjusted = [Fraction(0)] * len(p_values)
    running = Fraction(0)
    for rank, index in enumerate(order):
        running = max(running, min(Fraction(1), (len(p_values) - rank) * p_values[index]))
        adjusted[index] = running
    return adjusted


def corrected(results: Sequence[Tested], alphas: Sequence[float | str | Fraction]) -> list[Tested]:
    """All the tests of one run judged together (plan D5): a verdict stands only if its Holm-adjusted p-value is within the
    **strictest** level any of them declared. It can only take a finding away, never add one. Tests that were not computed
    (too little data, too large) are not counted."""

    if len(results) != len(alphas):
        raise ValueError("one level for each result")
    levels = [_level(alpha) for alpha in alphas]
    tested = [i for i, result in enumerate(results) if result.p_value is not None]
    if not tested:
        return list(results)
    strictest = min(levels[i] for i in tested)
    adjusted = holm_adjusted([results[i].p_value for i in tested])
    out = list(results)
    for i, value in zip(tested, adjusted, strict=True):
        if value > strictest and out[i].verdict in _UNCLEAR:
            out[i] = replace(out[i], verdict=_UNCLEAR[out[i].verdict])
    return out
