"""An exact Mann-Kendall trend test for short series, with or without ties (M7.3 stage A).

The statistic is S = (pairs where a later value is larger) - (pairs where it is smaller). Under the null hypothesis
that the order carries no information, every arrangement of the observed values is equally likely, so the exact
two-sided p-value is the share of arrangements whose |S| is at least the observed one. The number of arrangements
with a given number of "discordant" pairs is the coefficient of a q-multinomial polynomial (MacMahon), built here
with integer arithmetic: no randomness, no approximation, no dependency, and the same answer on every machine.
"""

from __future__ import annotations

from collections import Counter
from fractions import Fraction
from functools import cache, lru_cache
from itertools import combinations


@cache
def _q_binomial(m: int, r: int) -> tuple[int, ...]:
    """Coefficients of the Gaussian binomial [m choose r]_q (q-Pascal: [m,r] = [m-1,r-1] + q^r [m-1,r])."""

    if r < 0 or r > m:
        return (0,)
    if r == 0 or r == m:
        return (1,)
    left = _q_binomial(m - 1, r - 1)
    right = _q_binomial(m - 1, r)
    size = max(len(left), len(right) + r)
    out = [0] * size
    for index, value in enumerate(left):
        out[index] += value
    for index, value in enumerate(right):
        out[index + r] += value
    return tuple(out)


def _multiply(a: tuple[int, ...], b: tuple[int, ...]) -> tuple[int, ...]:
    out = [0] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        if x:
            for j, y in enumerate(b):
                out[i + j] += x * y
    return tuple(out)


@lru_cache(maxsize=4096)
def discordant_distribution(tie_counts: tuple[int, ...]) -> tuple[int, ...]:
    """How many arrangements of a multiset (group sizes `tie_counts`) have exactly d pairs in the wrong order."""

    polynomial: tuple[int, ...] = (1,)
    running = 0
    for size in tie_counts:
        running += size
        polynomial = _multiply(polynomial, _q_binomial(running, size))
    return polynomial


def concordance(values: list[float] | list[int]) -> tuple[int, int]:
    """(concordant, discordant) pairs in time order; tied pairs count in neither."""

    up = down = 0
    for i, j in combinations(range(len(values)), 2):
        if values[j] > values[i]:
            up += 1
        elif values[j] < values[i]:
            down += 1
    return up, down


def mann_kendall_exact(values: list[float] | list[int]) -> tuple[int, Fraction]:
    """(S, exact two-sided p-value) for a series in time order."""

    up, down = concordance(values)
    statistic = up - down
    pairs = up + down
    counts = tuple(sorted(Counter(values).values()))
    distribution = discordant_distribution(counts)
    total = sum(distribution)
    extreme = sum(
        weight for discordant, weight in enumerate(distribution) if abs(pairs - 2 * discordant) >= abs(statistic)
    )
    return statistic, Fraction(extreme, total)
