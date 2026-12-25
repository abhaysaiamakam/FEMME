"""M11.6 stage A: the discovery search against a slow, obvious reference, its safeguards one by one, and invented worlds
where we know what was put in. Synthetic only: nothing here is evidence about women or medicine."""

from dataclasses import replace
from fractions import Fraction
from itertools import product
from random import Random

import pytest

import app.discovery.search as discovery
from app.discovery.search import (
    Code,
    Definition,
    Status,
    alpha_at,
    check,
    onsets,
    search,
    stratified_tail,
    version_share,
)
from evaluation.discovery_worlds import (
    LINKED,
    NOTHING,
    TEST_DEFINITION,
    THINGS,
    diary,
    measure,
    measure_versions,
    stated_after_it_stopped,
)

ONE = replace(TEST_DEFINITION, pairs=(("a", "b"),))
YEAR = 364
ALL = list(range(YEAR))
STARTS = list(range(5, YEAR + 30, 28))
# every tenth day "a", and "b" the day after: as clear a link as can be written down
A = list(range(3, YEAR - 3, 10))
B = [day + 1 for day in A]


def run(definition=ONE, logged=ALL, a=A, b=B, starts=STARTS, excluded=(), as_of=YEAR - 1):
    return search(definition, logged, {"a": a, "b": b}, starts, excluded, as_of)


def only(result):
    assert result.status is Status.SEARCHED
    (row,) = result.results
    return row


# ---------------------------------------------------------------- against a reference


def enumerated(hits, strata):
    """Every way every onset could fall in or out of its stratum's window, one at a time."""
    shares = [Fraction(inside, days) for events, inside, days in strata for _ in range(events)]
    total = Fraction(0)
    for outcome in product((0, 1), repeat=len(shares)):
        if sum(outcome) >= hits:
            chance = Fraction(1)
            for fell, share in zip(outcome, shares, strict=True):
                chance *= share if fell else 1 - share
            total += chance
    return total


def test_the_stratified_tail_equals_counting_every_outcome():
    rng = Random(3)
    for _ in range(300):
        strata = []
        for _ in range(rng.randint(1, 4)):
            days = rng.randint(1, 9)
            strata.append((rng.randint(0, 3), rng.randint(0, days), days))
        hits = rng.randint(0, sum(events for events, _, _ in strata) + 1)
        assert stratified_tail(hits, strata) == enumerated(hits, strata)


def test_the_counts_equal_a_day_by_day_count():
    rng = Random(5)
    for _ in range(20):
        logged, things, starts = diary(NOTHING[-1], 400, rng)
        excluded = list(range(100, 140))
        definition = replace(TEST_DEFINITION, look_days=200, block_days=100)
        result = search(definition, logged, things, starts, excluded, 399)
        if result.status is not Status.SEARCHED:
            continue
        cutoff = logged[0] + result.look * 200
        days = [d for d in range(cutoff) if d in logged and d not in excluded]
        begins = {
            name: [d for d in sorted(found) if d - 1 not in found and d in days] for name, found in things.items()
        }
        for row in result.results:
            window = [d for d in days if any(0 <= d - start <= 1 for start in begins[row.first])]
            assert (row.events, row.days, row.window_days) == (len(begins[row.then]), len(days), len(window))
            assert row.hits == len([d for d in begins[row.then] if d in window])


def test_a_spell_is_one_onset():
    assert onsets([1, 2, 3, 6, 7, 20], 1) == [1, 6, 20]
    assert onsets([1, 2, 3, 6, 7, 20], 3) == [1, 20]


# ---------------------------------------------------------------- safeguards


def test_a_clear_link_is_stated_and_the_search_says_how_much_it_tried():
    result = run()
    assert only(result).code is Code.STATED
    assert (result.look, result.pairs_searched) == (2, 1)
    assert only(result).hits == only(result).events == len(B)


def test_nothing_is_searched_before_it_is_due_or_on_too_little():
    assert run(as_of=ONE.look_days - 2).status is Status.NOT_YET_DUE
    assert run(replace(ONE, min_span_days=200), as_of=ONE.look_days - 1).status is Status.TOO_SHORT
    assert run(logged=ALL[::3]).status is Status.LOGGING_TOO_THIN
    assert run(starts=STARTS[:2]).status is Status.CYCLE_CHECK_NOT_POSSIBLE
    assert only(run(a=A[:5])).code is Code.TOO_FEW_EVENTS
    assert only(run(b=B[:5])).code is Code.TOO_FEW_EVENTS


def test_past_menopause_she_is_searched_without_periods_and_only_then():
    assert run(starts=()).status is Status.CYCLE_CHECK_NOT_POSSIBLE
    result = search(ONE, ALL, {"a": A, "b": B}, (), (), YEAR - 1, past_menopause=True)
    assert only(result).code is Code.STATED


def test_past_menopause_days_up_to_her_last_recorded_period_are_left_alone():
    last = 100
    result = search(replace(ONE, min_span_days=1), ALL, {"a": A, "b": B}, (last - 28, last), (), YEAR - 1, past_menopause=True)
    first = last + ONE.cycle_edges[-1]
    assert result.status is Status.SEARCHED
    assert only(result).days == ((YEAR - first) // ONE.look_days) * ONE.look_days


def test_past_menopause_every_other_guard_stays():
    a = list(range(200, 260, 4))
    stretch = replace(ONE, block_days=60)
    result = search(stretch, ALL, {"a": a, "b": [day + 1 for day in a]}, (), (), YEAR - 1, past_menopause=True)
    assert only(result).code in (Code.EXPLAINED_BY_TIME, Code.NOT_IN_BOTH_HALVES)
    assert search(ONE, ALL[::3], {"a": A, "b": B}, (), (), YEAR - 1, past_menopause=True).status is Status.LOGGING_TOO_THIN


def test_records_after_the_last_look_change_nothing_until_the_next():
    at_look = run(as_of=YEAR - 1)
    later = search(ONE, ALL + list(range(YEAR, YEAR + 90)), {"a": A, "b": B + list(range(YEAR, YEAR + 90, 3))}, STARTS, (), YEAR + 89)
    assert later == at_look


def test_unlogged_and_excluded_days_are_not_counted():
    gap = [day for day in ALL if not 100 <= day < 160]
    assert only(run(logged=gap)).days == YEAR - 60
    assert only(run(logged=gap)).events == len([d for d in B if not 100 <= d < 160])
    assert only(run(excluded=range(100, 160))) == only(run(logged=gap))


def test_every_pair_tried_counts_against_the_rest():
    # a weak link that passes when it is the only question and fails among thirty
    rng = Random(2)
    a = sorted(rng.sample(range(0, YEAR, 3), 30))
    b = sorted({d + 1 for d in a[::5]} | set(rng.sample(range(YEAR), 20)))
    alone = replace(ONE, alpha=Fraction(1, 2))
    others = tuple(("a", f"x{i}") for i in range(30))
    many = replace(alone, pairs=(("a", "b"), *others))
    assert only(run(alone, a=a, b=b)).code is Code.STATED
    result = search(many, ALL, {"a": a, "b": b}, STARTS, (), YEAR - 1)
    assert result.results[0].code is Code.NOT_BEYOND_CHANCE


def test_each_look_may_spend_only_its_share(monkeypatch):
    assert sum(alpha_at(Fraction(1, 20), look) for look in range(1, 500)) < Fraction(1, 20)
    asked = []
    monkeypatch.setattr(discovery, "alpha_at", lambda alpha, look: asked.append((alpha, look)) or Fraction(0))
    assert only(run()).code is Code.NOT_BEYOND_CHANCE
    assert asked == [(ONE.alpha, 2)]


def test_two_things_that_only_follow_the_period_are_not_linked():
    # both always within three days of a period start; b begins the day after a no more often than the week would give
    where = [-3, -1, 1, -2, 0, 2, -3, -1, 1, -2, 0, -3, 1]
    then = [-2, 0, 2, -1, 1, 3, 0, -3, -1, 1, -3, 0, -2]
    a = [start + offset for start, offset in zip(STARTS, where, strict=False)]
    b = [start + offset for start, offset in zip(STARTS, then, strict=False)]
    assert only(run(a=a, b=b, definition=replace(ONE, cycle_edges=(-3, 4)))).code is Code.EXPLAINED_BY_CYCLE


def test_two_things_that_only_come_in_the_same_bad_stretch_are_not_linked():
    a = list(range(200, 260, 4))
    b = [day + 1 for day in a]
    row = only(run(a=a, b=b, definition=replace(ONE, block_days=60)))
    assert row.code in (Code.EXPLAINED_BY_TIME, Code.NOT_IN_BOTH_HALVES)


def test_a_link_in_one_half_of_her_history_only_is_not_stated():
    rng = Random(9)
    early = sorted(rng.sample(range(180), 14))
    a = early + list(range(183, YEAR - 2, 8))
    b = sorted(set(rng.sample(range(180), 14)) - {d + 1 for d in early} - set(early) | {d + 1 for d in a[14:]})
    assert only(run(a=a, b=b)).code is Code.NOT_IN_BOTH_HALVES


@pytest.mark.parametrize(
    "bad",
    [
        {"pairs": ()},
        {"pairs": (("a", "a"),)},
        {"pairs": (("a", "b"), ("a", "b"))},
        {"first_offset": 2, "last_offset": 1},
        {"alpha": Fraction(0)},
        {"alpha": Fraction(3, 4)},
        {"min_logged_share": Fraction(0)},
        {"min_events": 0},
        {"cycle_edges": ()},
        {"cycle_edges": (4, -2)},
        {"version": 0},
        {"recent_days": 0},
        {"recent_alpha": Fraction(0)},
    ],
)
def test_a_definition_that_could_weaken_the_search_is_refused(bad):
    with pytest.raises(ValueError):
        check(replace(ONE, **bad))
    with pytest.raises(ValueError):
        run(replace(ONE, **bad))


def test_more_than_it_may_compute_is_refused():
    pairs = tuple(("a", f"x{i}") for i in range(61))
    assert run(replace(ONE, pairs=pairs)).status is Status.TOO_LARGE


def test_the_same_records_give_the_same_answer():
    logged, things, starts = diary(LINKED[0], 730, Random(4))
    shuffled = {name: sorted(found, reverse=True) for name, found in reversed(list(things.items()))}
    first = search(TEST_DEFINITION, logged, things, starts, (), 729)
    assert search(TEST_DEFINITION, list(reversed(logged)), shuffled, list(reversed(starts)), (), 729) == first
    assert len(first.results) == len(TEST_DEFINITION.pairs) and len(THINGS) == 12
    assert isinstance(TEST_DEFINITION, Definition)


# ---------------------------------------------------------------- invented worlds (plan P1 to P4)


@pytest.mark.parametrize("world", NOTHING, ids=lambda world: world.name)
def test_with_nothing_real_almost_no_diary_is_ever_shown_anything(world):
    measured = measure(world, 24, 100)
    assert measured.shown_false <= 5, measured


def test_a_planted_link_is_found_and_the_rate_is_what_was_reported():
    assert measure(LINKED[2], 24, 100).found >= 75
    strong = measure(LINKED[0], 24, 100)
    assert strong.found >= 75 and strong.shown_false <= 5
    # early on it usually says nothing: that is the price, and it is pinned here so that loosening it is noticed
    assert measure(LINKED[0], 6, 100).found <= 25


# ---------------------------------------------------------------- one allowance for all versions, and still happening


def test_all_versions_together_may_spend_no_more_than_the_allowance():
    assert sum(version_share(v) for v in range(1, 2000)) < 1
    assert [version_share(v) for v in (1, 2, 3)] == [Fraction(1, 2), Fraction(1, 6), Fraction(1, 12)]


def test_a_later_version_needs_stronger_proof():
    rng = Random(2)
    a = sorted(rng.sample(range(0, YEAR, 3), 30))
    b = sorted({d + 1 for d in a[::4]} | set(rng.sample(range(YEAR), 20)))
    loose = replace(ONE, alpha=Fraction(1, 2))
    assert only(run(loose, a=a, b=b)).code is Code.STATED
    assert only(run(replace(loose, version=40), a=a, b=b)).code is Code.NOT_BEYOND_CHANCE


def test_a_link_no_longer_seen_is_not_stated():
    # the pair all through the first half year, then both still happening but no longer together
    a = list(range(3, 360, 10))
    b = [day + 1 if day < 180 else day + 5 for day in a]
    definition = replace(ONE, recent_days=150, alpha=Fraction(1, 2), block_days=364)
    assert only(run(definition, a=a, b=b)).code in (Code.NOT_SEEN_RECENTLY, Code.NOT_IN_BOTH_HALVES)
    recent_only = replace(ONE, recent_days=150)
    assert only(run(recent_only)).code is Code.STATED


def test_a_link_that_stopped_two_years_ago_is_rarely_stated():
    assert stated_after_it_stopped(36, 100) >= 75
    assert stated_after_it_stopped(60, 100) <= 5


@pytest.mark.parametrize("world", [w for w in NOTHING if w.past_menopause], ids=lambda w: w.name)
def test_ten_versions_one_after_another_stay_within_the_limit(world):
    assert measure_versions(world, 24, 60, 10) <= 3


def test_the_recent_stretch_is_judged_by_its_own_days():
    # "a" every fourth day for seven months, then once a month; "b" the day after, twice only in the recent stretch. Twice
    # is telling against how rarely "a" occurred lately, and not against how often it occurred over the whole year.
    early, late = list(range(2, 214, 4)), list(range(220, 360, 30))
    b = [day + 1 for day in early] + [late[0] + 1, late[2] + 1]
    assert only(run(replace(ONE, recent_days=150), a=early + late, b=b)).code is Code.STATED
