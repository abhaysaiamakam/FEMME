"""Validation study for the proposed M11.3 D12 (circular shift and trends), and a separate measurement of M7.3.

Reproducible: every cell of every table has its own seed made from its name, so the same code gives the same numbers in any
order and on any number of processes. Synthetic data only; nothing here is clinical and nothing is called by the service.

Run from the repository root (it only reads the service code; nothing imports it):

    cd intelligence && PYTHONPATH=. .venv/bin/python ../docs/engineering/evidence/m11_3_d12_validation.py --trials 2000

"Alarm rate" is the share of histories in which a method reports a relationship or a trend. In a null scenario there is none,
so it should be near the stated 0.05. In a planted scenario it is the power.
"""

from __future__ import annotations

import argparse
import sys
from bisect import bisect_left, bisect_right, insort
from collections.abc import Callable
from fractions import Fraction
from itertools import pairwise
from math import ceil, erfc, exp, pi, sin, sqrt
from multiprocessing import Pool
from random import Random
from statistics import median

from app.cross_condition import methods
from app.reproductive.analytics.engine import analyse_cycles
from app.reproductive.analytics.evaluation import build_input
from app.reproductive.analytics.exact_trend import mann_kendall_exact

ALPHA = 0.05


# ---- series ----

def ar(rng: Random, n: int, phi: float) -> list[float]:
    """Stationary first-order autoregression: persistence without a trend (phi 0 is independent noise)."""
    value = rng.gauss(0, 1 / sqrt(1 - phi * phi))
    out = []
    for _ in range(n):
        out.append(value)
        value = phi * value + rng.gauss(0, 1)
    return out


def walk(rng: Random, n: int) -> list[float]:
    value, out = 0.0, []
    for _ in range(n):
        value += rng.gauss(0, 1)
        out.append(value)
    return out


def season(n: int, start: int, amplitude: float = 1.5) -> list[float]:
    return [amplitude * sin(2 * pi * (start + i) / 12) for i in range(n)]


def poisson(rng: Random, mean: float) -> int:
    limit, product, count = exp(-mean), rng.random(), 0
    while product > limit:
        product *= rng.random()
        count += 1
    return count


def keep_random(rng: Random, x: list[float], y: list[float], n: int) -> tuple[list[float], list[float]]:
    at = sorted(rng.sample(range(len(x)), n))
    return [x[i] for i in at], [y[i] for i in at]


def pair_scenario(name: str, rng: Random, n: int) -> tuple[list[float], list[float]]:
    if name == "independent":
        return ar(rng, n, 0), ar(rng, n, 0)
    if name.startswith("persistence ") and "," not in name:
        phi = float(name.split()[1])
        return ar(rng, n, phi), ar(rng, n, phi)
    if name == "random walk":
        return walk(rng, n), walk(rng, n)
    if name == "both rise (same slope)":
        return [0.1 * i + v for i, v in enumerate(ar(rng, n, 0))], [0.1 * i + v for i, v in enumerate(ar(rng, n, 0))]
    if name == "both seasonal":
        start = rng.randrange(12)
        return [s + v for s, v in zip(season(n, start), ar(rng, n, 0))], [s + v for s, v in zip(season(n, start), ar(rng, n, 0))]
    if name == "counts, persistence 0.8":
        return [float(poisson(rng, 3 * exp(0.3 * v))) for v in ar(rng, n, 0.8)], [float(poisson(rng, 3 * exp(0.3 * v))) for v in ar(rng, n, 0.8)]
    if name.startswith("persistence 0.8, "):
        if name.endswith("20% missing"):
            total = ceil(n / 0.8)
            return keep_random(rng, ar(rng, total, 0.8), ar(rng, total, 0.8), n)
        if name.endswith("40% missing"):
            total = ceil(n / 0.6)
            return keep_random(rng, ar(rng, total, 0.8), ar(rng, total, 0.8), n)
        total = ceil(n / 0.75)  # one long gap
        x, y = ar(rng, total, 0.8), ar(rng, total, 0.8)
        start = rng.randrange(total - (total - n))
        cut = total - n
        return x[:start] + x[start + cut:], y[:start] + y[start + cut:]
    if name == "PLANTED, independent":
        x = ar(rng, n, 0)
        return x, [0.6 * a + 0.8 * b for a, b in zip(x, ar(rng, n, 0))]
    if name == "PLANTED, persistence 0.8":
        x = ar(rng, n, 0.8)
        return x, [a + 0.75 * b for a, b in zip(x, ar(rng, n, 0.8))]
    raise ValueError(name)


# ---- correlation methods ----

def _score(order: list[tuple[float, int]], y: list[float]) -> int:
    """Concordant minus discordant pairs, for y read in the order of x; ties in either count in neither."""
    seen: list[float] = []
    group: list[float] = []
    previous = None
    score = 0
    for x, i in order:
        if x != previous:
            for value in group:
                insort(seen, value)
            group, previous = [], x
        value = y[i]
        score += bisect_left(seen, value) - (len(seen) - bisect_right(seen, value))
        group.append(value)
    return score


def shift_p(x: list[float], y: list[float]) -> float:
    """The circular-shift test: the share of the n rotations of y (the unrotated one included) at least as extreme."""
    order = sorted((value, i) for i, value in enumerate(x))
    observed = abs(_score(order, y))
    return sum(abs(_score(order, y[k:] + y[:k])) >= observed for k in range(len(y))) / len(y)


def naive_p(x: list[float], y: list[float]) -> float | None:
    """The exact test that assumes independent pairs (stage B), where x has no repeated value."""
    if len(set(x)) != len(x):
        return None
    return float(mann_kendall_exact([value for _, value in sorted(zip(x, y))])[1])


def lag1(values: list[float]) -> float:
    mean = sum(values) / len(values)
    bottom = sum((v - mean) ** 2 for v in values)
    return sum((a - mean) * (b - mean) for a, b in pairwise(values)) / bottom if bottom else 0.0


def whiten(values: list[float]) -> list[float]:
    r = lag1(values)
    return [b - r * a for a, b in pairwise(values)]


def whitened_p(x: list[float], y: list[float]) -> float | None:
    return naive_p(whiten(x), whiten(y))


def slope(values: list[float]) -> float:
    return median((values[j] - values[i]) / (j - i) for i in range(len(values)) for j in range(i + 1, len(values)))


def detrend(values: list[float]) -> list[float]:
    b = slope(values)
    return [v - b * i for i, v in enumerate(values)]


def detrended_shift_p(x: list[float], y: list[float]) -> float:
    return shift_p(detrend(x), detrend(y))


CORRELATION_METHODS: dict[str, Callable[[list[float], list[float]], float | None]] = {
    "exact (stage B)": naive_p, "circular shift": shift_p, "detrend, then shift": detrended_shift_p, "pre-whiten, then exact": whitened_p,
}


# ---- trend methods ----

def trend_scenario(name: str, rng: Random, n: int) -> list[float]:
    if name == "independent":
        return ar(rng, n, 0)
    if name.startswith("persistence ") and "," not in name:
        return ar(rng, n, float(name.split()[1]))
    if name == "random walk":
        return walk(rng, n)
    if name == "seasonal (yearly)":
        return [s + v for s, v in zip(season(n, rng.randrange(12)), ar(rng, n, 0))]
    if name == "persistence 0.5, 30% missing":
        x = ar(rng, ceil(n / 0.7), 0.5)
        return [x[i] for i in sorted(rng.sample(range(len(x)), n))]
    if name == "counts: same health, logging rises 50% to 100%":
        out = []
        for i in range(n):
            chance = 0.5 + 0.5 * i / (n - 1)
            out.append(float(sum(rng.random() < chance for _ in range(poisson(rng, 6)))))
        return out
    if name == "PLANTED slope 0.05 sd a step":
        return [0.05 * i + v for i, v in enumerate(ar(rng, n, 0))]
    if name == "PLANTED slope 0.1 sd a step":
        return [0.1 * i + v for i, v in enumerate(ar(rng, n, 0))]
    raise ValueError(name)


def mk_p(values: list[float]) -> float:
    return float(mann_kendall_exact(values)[1])


def hamed_rao_p(values: list[float]) -> float:
    """Mann-Kendall with the variance corrected for serial correlation of the detrended ranks (Hamed and Rao 1998),
    normal approximation."""
    n = len(values)
    s = sum((b > a) - (b < a) for i, a in enumerate(values) for b in values[i + 1:])
    residuals = detrend(values)
    rank = {value: r for r, value in enumerate(sorted(residuals), start=1)}
    ranks = [float(rank[v]) for v in residuals]
    mean = sum(ranks) / n
    bottom = sum((r - mean) ** 2 for r in ranks)
    correction = 0.0
    for k in range(1, n - 2):
        rk = sum((ranks[i] - mean) * (ranks[i + k] - mean) for i in range(n - k)) / bottom
        if abs(rk) > 1.96 / sqrt(n):
            correction += (n - k) * (n - k - 1) * (n - k - 2) * rk
    factor = max(1 + 2 * correction / (n * (n - 1) * (n - 2)), 1e-9)
    variance = n * (n - 1) * (2 * n + 5) / 18 * factor
    return erfc(max(abs(s) - 1, 0) / sqrt(variance) / sqrt(2))


TREND_METHODS: dict[str, tuple[Callable[[list[float]], float], float]] = {
    "Mann-Kendall 0.05 (stage A)": (mk_p, ALPHA),
    "Mann-Kendall 0.01": (mk_p, 0.01),
    "pre-whitened": (lambda v: mk_p(whiten(v)), ALPHA),
    "Hamed-Rao": (hamed_rao_p, ALPHA),
}


# ---- cells ----

def correlation_cell(args: tuple[str, int, int]) -> dict[str, float | None]:
    scenario, n, trials = args
    rng = Random(f"correlation|{scenario}|{n}")
    hits: dict[str, int] = dict.fromkeys(CORRELATION_METHODS, 0)
    missing: set[str] = set()
    for _ in range(trials):
        x, y = pair_scenario(scenario, rng, n)
        for name, method in CORRELATION_METHODS.items():
            p = method(x, y)
            if p is None:
                missing.add(name)
            else:
                hits[name] += p <= ALPHA
    return {name: None if name in missing else count / trials for name, count in hits.items()}


def trend_cell(args: tuple[str, int, int]) -> dict[str, float]:
    scenario, n, trials = args
    rng = Random(f"trend|{scenario}|{n}")
    hits: dict[str, int] = dict.fromkeys(TREND_METHODS, 0)
    for _ in range(trials):
        values = trend_scenario(scenario, rng, n)
        for name, (method, level) in TREND_METHODS.items():
            hits[name] += method(values) <= level
    return {name: count / trials for name, count in hits.items()}


def detect_cell(args: tuple[float, int, int]) -> float:
    """How often a lag-1 check (beyond 1.96 / sqrt n) notices persistence that is there."""
    phi, n, trials = args
    rng = Random(f"detect|{phi}|{n}")
    return sum(abs(lag1(ar(rng, n, phi))) > 1.96 / sqrt(n) for _ in range(trials)) / trials


def holm_cell(args: tuple[float, int, int]) -> tuple[float, float]:
    """Chance of at least one alarm among m null trend tests (24 points), uncorrected and Holm."""
    phi, m, trials = args
    rng = Random(f"holm|{phi}|{m}")
    plain = corrected = 0
    for _ in range(trials):
        ps = [mann_kendall_exact(ar(rng, 24, phi))[1] for _ in range(m)]
        plain += min(ps) <= Fraction(1, 20)
        corrected += min(methods.holm_adjusted(ps)) <= Fraction(1, 20)
    return plain / trials, corrected / trials


def looks_cell(args: tuple[float, int]) -> tuple[float, float]:
    """One history looked at again each month from 12 to 24 points: alarm at the 24th only, or at any look."""
    phi, trials = args
    rng = Random(f"looks|{phi}")
    final = ever = 0
    for _ in range(trials):
        values = ar(rng, 24, phi)
        alarms = [mk_p(values[:k]) <= ALPHA for k in range(12, 25)]
        final += alarms[-1]
        ever += any(alarms)
    return final / trials, ever / trials


def shift_power_cell(args: tuple[int, int, int]) -> float:
    n, m, trials = args
    rng = Random(f"shift-power|{n}|{m}")
    return sum(shift_p(*pair_scenario("PLANTED, independent", rng, n)) <= ALPHA / m for _ in range(trials)) / trials


def cycle_lengths(name: str, rng: Random, count: int) -> list[int]:
    if name == "independent, sd 1.5":
        values = [1.5 * v for v in ar(rng, count, 0)]
    elif name == "independent, sd 3":
        values = [3 * v for v in ar(rng, count, 0)]
    elif name.startswith("persistence ") and "," not in name:
        phi = float(name.split()[1])
        values = [1.5 * sqrt(1 - phi * phi) * v for v in ar(rng, count, phi)]  # same spread, more persistence
    else:  # random walk, one-day steps
        values = walk(rng, count)
    return [max(18, round(29 + v)) for v in values]


def direction(values: list[int]) -> bool:
    """The accepted M7.3 analysis as the service runs it, unchanged: does it name a direction for cycle length?"""
    return analyse_cycles(build_input(values)).trends[0].direction in ("LENGTHENING", "SHORTENING")


def m73_cell(args: tuple[str, int, int]) -> float:
    name, count, trials = args
    rng = Random(f"m73|{name}|{count}")
    return sum(direction(cycle_lengths(name, rng, count)) for _ in range(trials)) / trials


def m73_looks_cell(args: tuple[str, int]) -> tuple[float, float]:
    name, trials = args
    rng = Random(f"m73-looks|{name}")
    final = ever = 0
    for _ in range(trials):
        values = cycle_lengths(name, rng, 24)
        alarms = [direction(values[:k]) for k in range(12, 25)]
        final += alarms[-1]
        ever += any(alarms)
    return final / trials, ever / trials


# ---- counts with repeated values, the shape of real data (headaches per cycle) ----

COUNT_SCENARIOS = ["independent counts", "counts, persistence 0.5", "counts, persistence 0.8", "PLANTED counts"]


def counts_pair(name: str, rng: Random, n: int) -> tuple[list[float], list[float]]:
    phi = 0.8 if name.endswith("0.8") else 0.5 if name.endswith("0.5") else 0.0
    scale = sqrt(1 - phi * phi)
    a = [scale * v for v in ar(rng, n, phi)]
    b = [scale * v for v in ar(rng, n, phi)]
    if name == "PLANTED counts":
        b = [0.7 * x + 0.7 * y for x, y in zip(a, b)]
    return [float(poisson(rng, 3 * exp(0.5 * v))) for v in a], [float(poisson(rng, 3 * exp(0.5 * v))) for v in b]


def counts_cell(args: tuple[str, int, int]) -> dict[str, float]:
    """The stage B test as built (seeded permutation where both series repeat; 499 permutations here for time), and the two
    alternatives built on the same test."""
    scenario, n, trials = args
    methods.PERMUTATIONS = 499  # this process only
    rng = Random(f"counts|{scenario}|{n}")
    hits = {"exact or seeded (stage B)": 0, "circular shift": 0, "pre-whiten, then stage B": 0}
    for _ in range(trials):
        x, y = counts_pair(scenario, rng, n)
        if len(set(x)) == 1 or len(set(y)) == 1:
            continue
        hits["exact or seeded (stage B)"] += float(methods._association_p(x, y)[0]) <= ALPHA
        hits["circular shift"] += shift_p(x, y) <= ALPHA
        hits["pre-whiten, then stage B"] += float(methods._association_p(whiten(x), whiten(y))[0]) <= ALPHA
    return {name: value / trials for name, value in hits.items()}


# ---- report ----

def show(value: float | None) -> str:
    return "n/a" if value is None else f"{value:.3f}"


def table(title: str, columns: list[str], rows: list[list[str]]) -> None:
    print(f"\n### {title}\n")
    print("| " + " | ".join(columns) + " |")
    print("|" + "---|" * len(columns))
    for row in rows:
        print("| " + " | ".join(row) + " |")
    sys.stdout.flush()


PAIR_SCENARIOS = [
    "independent", "persistence 0.3", "persistence 0.5", "persistence 0.8", "persistence 0.95", "random walk", "both rise (same slope)",
    "both seasonal", "counts, persistence 0.8", "persistence 0.8, 20% missing", "persistence 0.8, 40% missing", "persistence 0.8, one long gap",
    "PLANTED, independent", "PLANTED, persistence 0.8",
]
TREND_SCENARIOS = [
    "independent", "persistence 0.3", "persistence 0.5", "persistence 0.8", "random walk", "seasonal (yearly)", "persistence 0.5, 30% missing",
    "counts: same health, logging rises 50% to 100%", "PLANTED slope 0.05 sd a step", "PLANTED slope 0.1 sd a step",
]
PAIR_SIZES = [12, 20, 24, 36, 48, 60]
TREND_SIZES = [12, 24, 36, 60]
CYCLE_SERIES = ["independent, sd 1.5", "independent, sd 3", "persistence 0.3", "persistence 0.5", "persistence 0.8", "random walk"]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--trials", type=int, default=2000)
    trials = parser.parse_args().trials
    print(f"trials per cell: {trials}; level {ALPHA}; standard error of a rate near 0.05 is about {sqrt(0.05 * 0.95 / trials):.3f}")
    with Pool() as pool:
        cells = [(s, n, trials) for s in PAIR_SCENARIOS for n in PAIR_SIZES]
        results = dict(zip([(s, n) for s, n, _ in cells], pool.map(correlation_cell, cells, chunksize=1)))
        for method in CORRELATION_METHODS:
            table(f"Correlation: {method}", ["scenario", *[f"n={n}" for n in PAIR_SIZES]], [[s, *[show(results[s, n][method]) for n in PAIR_SIZES]] for s in PAIR_SCENARIOS])

        cells = [(s, n, trials) for s in TREND_SCENARIOS for n in TREND_SIZES]
        trends = dict(zip([(s, n) for s, n, _ in cells], pool.map(trend_cell, cells, chunksize=1)))
        for method in TREND_METHODS:
            table(f"Trend: {method}", ["scenario", *[f"n={n}" for n in TREND_SIZES]], [[s, *[show(trends[s, n][method]) for n in TREND_SIZES]] for s in TREND_SCENARIOS])

        phis = [0.0, 0.5, 0.8]
        found = pool.map(detect_cell, [(p, n, trials) for p in phis for n in PAIR_SIZES])
        table("Can persistence be detected from her own series? (share of series flagged)", ["persistence", *[f"n={n}" for n in PAIR_SIZES]],
              [[str(p), *[show(found[i * len(PAIR_SIZES) + j]) for j in range(len(PAIR_SIZES))]] for i, p in enumerate(phis)])

        sizes = [1, 2, 3, 5]
        rows = []
        for phi in (0.0, 0.5):
            out = pool.map(holm_cell, [(phi, m, trials) for m in sizes])
            rows.append([f"persistence {phi}, uncorrected", *[show(a) for a, _ in out]])
            rows.append([f"persistence {phi}, Holm", *[show(b) for _, b in out]])
        table("At least one false alarm among m tests (trend, 24 points)", ["", *[f"m={m}" for m in sizes]], rows)

        out = pool.map(looks_cell, [(p, trials) for p in phis])
        table("The same history looked at again every month (12 to 24 points)", ["persistence", "alarm at the last look", "alarm at some look"],
              [[str(p), show(a), show(b)] for p, (a, b) in zip(phis, out)])

        shift_sizes = [20, 24, 36, 48, 60]
        ms = [1, 2, 3]
        power = pool.map(shift_power_cell, [(n, m, trials) for m in ms for n in shift_sizes])
        table("Circular shift: power for a planted association (correlation about 0.6), by number of tests sharing the level",
              ["tests", *[f"n={n}" for n in shift_sizes]], [[str(m), *[show(power[i * len(shift_sizes) + j]) for j in range(len(shift_sizes))]] for i, m in enumerate(ms)])
        table("Smallest number of pairs at which the circular shift can report anything", ["tests", "1", "2", "3", "4", "5"],
              [["pairs needed", *[str(ceil(m / ALPHA)) for m in (1, 2, 3, 4, 5)]]])

        few = min(trials, 500)
        sizes_c = [20, 24, 36, 60]
        cells = [(s, n, few) for s in COUNT_SCENARIOS for n in sizes_c]
        tied = dict(zip([(s, n) for s, n, _ in cells], pool.map(counts_cell, cells, chunksize=1)))
        for method in ("exact or seeded (stage B)", "circular shift", "pre-whiten, then stage B"):
            table(f"Counts with repeated values ({few} histories): {method}", ["scenario", *[f"n={n}" for n in sizes_c]],
                  [[s, *[show(tied[s, n][method]) for n in sizes_c]] for s in COUNT_SCENARIOS])

        counts = [8, 12, 24]
        cells = [(s, c, trials) for s in CYCLE_SERIES for c in counts]
        m73 = dict(zip([(s, c) for s, c, _ in cells], pool.map(m73_cell, cells, chunksize=1)))
        table("ACCEPTED M7.3 cycle-length trend, unchanged: share of histories with no real trend told 'lengthening' or 'shortening'",
              ["cycle lengths", *[f"{c} cycles" for c in counts]], [[s, *[show(m73[s, c]) for c in counts]] for s in CYCLE_SERIES])
        looked = pool.map(m73_looks_cell, [(s, max(trials // 4, 100)) for s in CYCLE_SERIES])
        table(f"ACCEPTED M7.3, asked again after every new cycle from 12 to 24 ({max(trials // 4, 100)} histories)",
              ["cycle lengths", "named a direction at 24", "named one at some time"], [[s, show(a), show(b)] for s, (a, b) in zip(CYCLE_SERIES, looked)])


if __name__ == "__main__":
    main()
