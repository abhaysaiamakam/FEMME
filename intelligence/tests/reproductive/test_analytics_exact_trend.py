"""The exact Mann-Kendall test against a brute-force reference (M7.3 stage A, REP-008)."""

import random
from fractions import Fraction
from itertools import permutations

import pytest

from app.reproductive.analytics.exact_trend import (
    concordance,
    discordant_distribution,
    mann_kendall_exact,
)


def brute_force_p(values: list[int]) -> Fraction:
    """Every distinct arrangement of the values, counted one by one: the definition of the exact test."""

    up, down = concordance(values)
    observed = abs(up - down)
    arrangements = set(permutations(values))
    extreme = 0
    for arrangement in arrangements:
        u, d = concordance(list(arrangement))
        extreme += abs(u - d) >= observed
    return Fraction(extreme, len(arrangements))


def test_the_exact_p_value_equals_the_brute_force_definition_on_hundreds_of_random_small_series_with_and_without_ties():
    rng = random.Random(8)
    for _ in range(400):
        size = rng.randint(2, 8)
        values = [rng.randint(1, rng.choice([2, 3, 5, 9])) for _ in range(size)]
        assert mann_kendall_exact(values)[1] == brute_force_p(values), values


def test_known_values_worked_by_hand():
    # six strictly increasing values: only the increasing and decreasing orders reach |S| = 15, so p = 2 / 720
    assert mann_kendall_exact([1, 2, 3, 4, 5, 6]) == (15, Fraction(2, 720))
    assert mann_kendall_exact([6, 5, 4, 3, 2, 1]) == (-15, Fraction(2, 720))
    # all equal: nothing is ordered, every arrangement is the same: S = 0 and p = 1
    assert mann_kendall_exact([28, 28, 28, 28]) == (0, Fraction(1))
    # two values, three of one and three of the other, in perfect order: 9 concordant pairs, 20 arrangements,
    # only 1 + 1 reach |S| = 9
    assert mann_kendall_exact([1, 1, 1, 2, 2, 2]) == (9, Fraction(2, 20))
    # 24 distinct values in order: p = 2 / 24!
    assert mann_kendall_exact(list(range(24)))[1] == Fraction(2, 620448401733239439360000)


def test_the_statistic_and_p_value_are_symmetric_under_reversal_and_unchanged_by_any_order_preserving_relabelling():
    rng = random.Random(3)
    for _ in range(100):
        values = [rng.randint(0, 6) for _ in range(rng.randint(3, 12))]
        s, p = mann_kendall_exact(values)
        s_rev, p_rev = mann_kendall_exact(values[::-1])
        assert (s_rev, p_rev) == (-s, p)
        relabelled = [3 * value + 100 for value in values]
        assert mann_kendall_exact(relabelled) == (s, p)


def test_the_distribution_of_discordant_pairs_sums_to_the_number_of_distinct_arrangements():
    assert sum(discordant_distribution((1, 1, 1, 1))) == 24            # 4 distinct values: 4!
    assert sum(discordant_distribution((2, 2))) == 6                   # two pairs of ties: 4! / (2! 2!)
    assert sum(discordant_distribution((3, 1, 2))) == 60               # 6! / (3! 1! 2!)
    assert discordant_distribution((1, 1, 1)) == (1, 2, 2, 1)         # the Mahonian numbers for n = 3


@pytest.mark.parametrize("size", [6, 12, 24])
def test_the_p_value_is_a_probability_and_a_flat_series_is_never_significant(size):
    rng = random.Random(size)
    for _ in range(20):
        _, p = mann_kendall_exact([rng.randint(25, 32) for _ in range(size)])
        assert 0 < p <= 1
    assert mann_kendall_exact([30] * size)[1] == 1
