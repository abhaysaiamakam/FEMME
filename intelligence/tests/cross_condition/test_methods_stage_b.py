"""M11.3 stage B: correlation, personal baseline, rule-named anomalies and correction for several tests.

All numbers, including every level, minimum and multiple, are synthetic test data.
"""

from __future__ import annotations

import random
from fractions import Fraction
from itertools import permutations
from math import sqrt

import pytest

from app.cross_condition import methods
from app.cross_condition.methods import Verdict

ALPHA = "0.05"


def naive_tau(xs, ys):
    n = len(xs)
    plus = minus = tie_x = tie_y = 0
    for i in range(n):
        for j in range(i + 1, n):
            a, b = xs[j] - xs[i], ys[j] - ys[i]
            tie_x += a == 0
            tie_y += b == 0
            plus += a * b > 0
            minus += a * b < 0
    pairs = n * (n - 1) // 2
    return (plus - minus) / sqrt((pairs - tie_x) * (pairs - tie_y))


def naive_permutation_p(xs, ys) -> Fraction:
    def score(other):
        return sum(((xs[j] > xs[i]) - (xs[j] < xs[i])) * ((other[j] > other[i]) - (other[j] < other[i])) for i in range(len(xs)) for j in range(i + 1, len(xs)))

    observed = abs(score(ys))
    every = list(permutations(ys))
    return Fraction(sum(abs(score(other)) >= observed for other in every), len(every))


class TestCorrelation:
    def test_perfectly_together_and_perfectly_apart(self):
        up = methods.correlation([1, 2, 3, 4, 5, 6], [10, 20, 30, 40, 50, 60], alpha=ALPHA, min_pairs=4)
        assert (up.verdict, up.tau, up.p_value, up.method, up.interval) == (Verdict.POSITIVE_ASSOCIATION, 1.0, Fraction(2, 720), "EXACT", (1.0, 1.0))
        down = methods.correlation([1, 2, 3, 4, 5, 6], [6, 5, 4, 3, 2, 1], alpha=ALPHA, min_pairs=4)
        assert (down.verdict, down.tau) == (Verdict.NEGATIVE_ASSOCIATION, -1.0)

    def test_tau_and_the_exact_p_agree_with_the_naive_reference(self):
        rng = random.Random(5)
        for _ in range(60):
            n = rng.randint(3, 7)
            xs = rng.sample(range(50), n)
            ys = [rng.randint(0, 4) for _ in range(n)]
            if len(set(ys)) == 1:
                continue
            for first, second in ((xs, ys), (ys, xs)):
                result = methods.correlation(first, second, alpha=ALPHA, min_pairs=3)
                assert result.method == "EXACT"
                assert result.tau == pytest.approx(naive_tau(first, second))
                assert result.p_value == naive_permutation_p(xs, ys), (xs, ys)

    def test_with_repeats_in_both_the_seeded_p_is_close_to_the_full_count(self):
        rng = random.Random(6)
        for _ in range(8):
            xs = [rng.randint(0, 2) for _ in range(7)]
            ys = [rng.randint(0, 2) for _ in range(7)]
            if len(set(xs)) in (1, 7) or len(set(ys)) in (1, 7):
                continue
            result = methods.correlation(xs, ys, alpha=ALPHA, min_pairs=3)
            assert result.method == "SEEDED_PERMUTATION"
            assert float(result.p_value) == pytest.approx(float(naive_permutation_p(xs, ys)), abs=0.03)

    def test_the_same_data_gives_the_same_answer_in_any_order(self):
        xs = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]
        ys = [2, 1, 2, 3, 3, 3, 5, 4, 4, 6]
        first = methods.correlation(xs, ys, alpha=ALPHA, min_pairs=3)
        order = [7, 2, 9, 0, 4, 1, 8, 6, 3, 5]
        again = methods.correlation([xs[i] for i in order], [ys[i] for i in order], alpha=ALPHA, min_pairs=3)
        assert first == again

    def test_the_interval_is_ordered_inside_minus_one_to_one_and_is_wider_for_a_stricter_level(self):
        xs, ys = [1, 2, 3, 4, 5, 6, 7, 8], [2, 1, 4, 3, 6, 5, 8, 7]
        loose = methods.correlation(xs, ys, alpha="0.2", min_pairs=3).interval
        strict = methods.correlation(xs, ys, alpha="0.02", min_pairs=3).interval
        assert -1 <= strict[0] <= loose[0] <= loose[1] <= strict[1] <= 1

    def test_not_enough_or_too_much_or_nothing_to_relate(self):
        assert methods.correlation([1, 2, 3], [1, 2, 3], alpha=ALPHA, min_pairs=4).verdict is Verdict.NOT_ENOUGH_DATA
        assert methods.correlation([1, 2], [1, 2], alpha=ALPHA, min_pairs=1).verdict is Verdict.NOT_ENOUGH_DATA
        assert methods.correlation([1, 1, 1, 1], [1, 2, 3, 4], alpha=ALPHA, min_pairs=3).verdict is Verdict.NOT_ENOUGH_DATA
        long = list(range(methods.MAX_PAIRS + 1))
        assert methods.correlation(long, long, alpha=ALPHA, min_pairs=3).verdict is Verdict.TOO_LARGE
        with pytest.raises(ValueError):
            methods.correlation([1, 2, 3], [1, 2], alpha=ALPHA, min_pairs=3)


BAND = {"spread_multiple": 2, "min_spread": 0, "min_history": 5, "min_recent": 1}


class TestPersonalBaseline:
    def test_hand_worked_median_and_spread(self):
        result = methods.personal_baseline([10, 12, 14, 16, 18], [20, 19, 13, 6, 5], **BAND)
        # median 14; absolute deviations 4,2,0,2,4 so their median is 2; the band is 10 to 18
        assert (result.usual, result.spread, result.threshold, result.recent_median) == (14.0, 2.0, 4.0, 13.0)
        assert result.verdict is Verdict.WITHIN_HER_USUAL
        assert [item.value for item in result.positions] == ["ABOVE_HER_USUAL", "ABOVE_HER_USUAL", "WITHIN_HER_USUAL", "BELOW_HER_USUAL", "BELOW_HER_USUAL"]

    def test_the_edges_of_the_band_are_within_it(self):
        result = methods.personal_baseline([10, 12, 14, 16, 18], [18, 10], **BAND)
        assert set(result.positions) == {Verdict.WITHIN_HER_USUAL}

    def test_a_history_that_never_varies_needs_the_floor_the_relationship_gives(self):
        flat = [28, 28, 28, 28, 28]
        assert methods.personal_baseline(flat, [29], **BAND).verdict is Verdict.ABOVE_HER_USUAL
        assert methods.personal_baseline(flat, [29], **{**BAND, "min_spread": 2}).verdict is Verdict.WITHIN_HER_USUAL

    def test_not_enough_data_on_either_side(self):
        for history, recent in (([1, 2, 3, 4], [1]), ([1, 2, 3, 4, 5], [])):
            result = methods.personal_baseline(history, recent, **BAND)
            assert (result.verdict, result.positions, result.usual) == (Verdict.NOT_ENOUGH_DATA, (), None)

    @pytest.mark.parametrize("change", [{"spread_multiple": 0}, {"spread_multiple": -1}, {"min_spread": -1}, {"min_history": 0}, {"min_recent": 0}])
    def test_refuses_settings_that_make_no_band(self, change):
        with pytest.raises(ValueError):
            methods.personal_baseline([1, 2, 3, 4, 5], [1], **{**BAND, **change})


class TestAnomalies:
    def test_each_flag_names_the_value_and_the_rule(self):
        baseline = methods.personal_baseline([10, 12, 14, 16, 18], [14, 30, 1], **BAND)
        flags = methods.anomalies(baseline, rule="synthetic-rule@1")
        assert [(flag.index, flag.position, flag.rule) for flag in flags] == [(1, Verdict.ABOVE_HER_USUAL, "synthetic-rule@1"), (2, Verdict.BELOW_HER_USUAL, "synthetic-rule@1")]

    def test_nothing_without_a_baseline_and_never_without_a_rule(self):
        nothing = methods.personal_baseline([1], [9], **BAND)
        assert methods.anomalies(nothing, rule="r") == ()
        with pytest.raises(ValueError):
            methods.anomalies(nothing, rule="")


def proportion(p):
    return methods.Proportion(Verdict.MORE_THAN_EXPECTED, Fraction(1), Fraction(1, 2), p, None)


class TestCorrection:
    def test_hand_worked_holm(self):
        values = [Fraction(1, 100), Fraction(4, 100), Fraction(3, 100), Fraction(1, 200)]
        # sorted .005, .01, .03, .04 times 4, 3, 2, 1 = .02, .03, .06, .04 -> never falling: .02, .03, .06, .06
        assert methods.holm_adjusted(values) == [Fraction(3, 100), Fraction(6, 100), Fraction(6, 100), Fraction(2, 100)]
        assert methods.holm_adjusted([Fraction(9, 10), Fraction(8, 10)]) == [Fraction(1), Fraction(1)]
        assert methods.holm_adjusted([]) == []

    def test_takes_a_finding_away_when_many_were_tried(self):
        results = [proportion(Fraction(3, 100)), proportion(Fraction(4, 100))]
        assert [item.verdict for item in methods.corrected(results, [ALPHA, ALPHA])] == [Verdict.NO_CLEAR_DIFFERENCE] * 2
        assert methods.corrected(results[:1], [ALPHA])[0].verdict is Verdict.MORE_THAN_EXPECTED
        kept = methods.corrected([proportion(Fraction(1, 1000)), proportion(Fraction(4, 100))], [ALPHA, ALPHA])
        assert [item.verdict for item in kept] == [Verdict.MORE_THAN_EXPECTED, Verdict.MORE_THAN_EXPECTED]

    def test_judges_all_by_the_strictest_level_declared(self):
        results = [proportion(Fraction(2, 100)), proportion(Fraction(1, 1000))]
        assert methods.corrected(results, ["0.05", "0.01"])[0].verdict is Verdict.NO_CLEAR_DIFFERENCE
        assert methods.corrected(results, ["0.05", "0.05"])[0].verdict is Verdict.MORE_THAN_EXPECTED

    def test_never_adds_a_finding_and_ignores_what_was_not_computed(self):
        unclear = methods.Proportion(Verdict.NO_CLEAR_DIFFERENCE, Fraction(1, 2), Fraction(1, 2), Fraction(1, 1000), None)
        nothing = methods.against_exposure(0, 0, 1, 2, alpha=ALPHA, min_events=1)
        out = methods.corrected([unclear, nothing, nothing, proportion(Fraction(4, 100))], [ALPHA] * 4)
        assert [item.verdict for item in out] == [Verdict.NO_CLEAR_DIFFERENCE, Verdict.NOT_ENOUGH_DATA, Verdict.NOT_ENOUGH_DATA, Verdict.MORE_THAN_EXPECTED]
        assert methods.corrected([nothing], [ALPHA]) == [nothing]
        with pytest.raises(ValueError):
            methods.corrected([nothing], [])

    def test_applies_to_every_kind_of_test(self):
        ups = [1, 2, 3, 4, 5]
        many = [
            methods.trend(ups, alpha=ALPHA, min_points=2),
            methods.correlation(ups, ups, alpha=ALPHA, min_pairs=3),
            methods.compare_shares(0, 3, 3, 3, alpha="0.2", min_per_group=1),
            methods.compare_values([1, 2, 3], [4, 5, 6], alpha="0.2", min_per_group=1),
        ]
        assert all(item.verdict not in (Verdict.NO_CLEAR_CHANGE, Verdict.NO_CLEAR_DIFFERENCE, Verdict.NO_CLEAR_ASSOCIATION) for item in many)
        judged = methods.corrected(many, [ALPHA, ALPHA, "0.2", "0.2"])
        assert [item.verdict for item in judged] == [Verdict.NO_CLEAR_CHANGE, Verdict.NO_CLEAR_ASSOCIATION, Verdict.NO_CLEAR_DIFFERENCE, Verdict.NO_CLEAR_DIFFERENCE]


class TestPinnedAndEdges:
    """Seeded results are pinned: a change in the seed, the counting or the percentile rule changes the method and must be seen."""

    XS = (1, 1, 2, 2, 3, 3, 4, 4)
    YS = (2, 3, 1, 2, 3, 2, 4, 3)

    def test_the_seeded_p_value_and_interval_are_pinned_and_near_the_full_count(self):
        result = methods.correlation(self.XS, self.YS, alpha=ALPHA, min_pairs=3)
        assert result.method == "SEEDED_PERMUTATION"
        assert result.p_value == Fraction(1176, 5000)
        assert float(result.p_value) == pytest.approx(float(naive_permutation_p(self.XS, self.YS)), abs=0.02)
        assert result.interval == pytest.approx((-0.31008683647302115, 0.8581163303210331), abs=1e-12)
        assert result.verdict is Verdict.NO_CLEAR_ASSOCIATION

    def test_the_seeded_p_value_counts_the_observed_arrangement_so_is_never_zero(self):
        same = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]
        assert methods.correlation(same, same, alpha=ALPHA, min_pairs=3).p_value == Fraction(1, methods.PERMUTATIONS + 1)

    def test_an_exact_correlation_above_the_level_is_not_clear(self):
        result = methods.correlation([1, 2, 3, 4], [1, 3, 2, 4], alpha=ALPHA, min_pairs=3)
        assert result.tau > 0 and result.p_value > Fraction(1, 20)
        assert result.verdict is Verdict.NO_CLEAR_ASSOCIATION

    def test_series_of_different_length_are_refused_by_name(self):
        with pytest.raises(ValueError, match="pair up"):
            methods.correlation(list(range(methods.MAX_PAIRS + 2)), [1], alpha=ALPHA, min_pairs=3)

    def test_the_usual_value_is_her_median_not_her_mean(self):
        result = methods.personal_baseline([10, 11, 12, 13, 100], [12], **BAND)
        assert (result.usual, result.spread) == (12.0, 1.0)

    def test_each_side_has_its_own_minimum(self):
        assert methods.personal_baseline([1, 2, 3, 4, 5], [3], **{**BAND, "min_recent": 2}).verdict is Verdict.NOT_ENOUGH_DATA

    def test_a_result_exactly_at_the_corrected_level_stands(self):
        results = [proportion(Fraction(1, 40)), proportion(Fraction(1, 1000))]
        assert methods.corrected(results, [Fraction(1, 40)] * 2)[0].verdict is Verdict.MORE_THAN_EXPECTED


def test_the_strength_alone_refuses_series_that_do_not_pair_up():
    assert methods.kendall_tau([1, 2, 3], [1, 2, 3]) == 1.0
    assert methods.kendall_tau([1, 1, 1], [1, 2, 3]) is None
    with pytest.raises(ValueError, match="pair up"):
        methods.kendall_tau([1, 2, 3], [1, 2])
