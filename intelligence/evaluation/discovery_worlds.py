"""Invented diaries for testing personal pattern discovery (M11.6 stage A).

**Synthetic only.** These worlds show whether the arithmetic behaves as designed when we know what was put in. They say
nothing about women, symptoms or medicine, and are never clinical or real-world validation. The settings below are test
settings, not approved ones.

    python -m evaluation.discovery_worlds 300     # the full table, from this folder's parent
"""

from __future__ import annotations

import random
import sys
from dataclasses import dataclass, replace
from fractions import Fraction

from app.discovery.search import Code, Definition, Status, search

THINGS = tuple(f"t{i}" for i in range(12))
LISTED = (("t0", "t1"), *((f"t{i}", f"t{i + 1}") for i in range(1, 11)), *((f"t{i}", f"t{i + 2}") for i in range(9)))

TEST_DEFINITION = Definition(
    pairs=LISTED,
    first_offset=0,
    last_offset=1,
    episode_free_days=1,
    alpha=Fraction(1, 20),
    look_days=182,
    min_span_days=182,
    min_logged_share=Fraction(1, 2),
    min_events=8,
    min_anchor_events=8,
    min_period_starts=4,
    cycle_edges=(-13, -6, -2, 4, 11),
    block_days=91,
    version=1,
    recent_days=365,
    recent_alpha=Fraction(1, 20),
)


@dataclass(frozen=True)
class World:
    name: str
    link: float = 0.0  # chance that t1 begins the day after t0 begins: the one true pair
    cycle: tuple[int, int] | None = None  # days from a period start on which every symptom is likelier
    bad_stretch: bool = False  # sixty days on which every symptom is likelier
    uneven: bool = False  # she mostly logs on days with a symptom
    stretch_rate: float = 0.15  # how much likelier, in the bad two months
    worsening: bool = False  # every symptom becomes steadily likelier over the whole diary
    past_menopause: bool = False  # no periods, and recorded as past menopause
    link_months: int | None = None  # the true pair stops after this many months


NOTHING = (
    World("nothing real"),
    World("both follow the period", cycle=(-3, 2)),
    World("both follow a mid-cycle day", cycle=(11, 14)),
    World("a bad two months", bad_stretch=True),
    World("a very bad two months", bad_stretch=True, stretch_rate=0.35),
    World("everything slowly getting more frequent", worsening=True),
    World("logs mostly on bad days", uneven=True),
    World("period, bad months and uneven logging", cycle=(-3, 2), bad_stretch=True, uneven=True),
    World("past menopause, nothing real", past_menopause=True),
    World("past menopause, a very bad two months", past_menopause=True, bad_stretch=True, stretch_rate=0.35),
    World("past menopause, slowly more frequent", past_menopause=True, worsening=True),
    World("past menopause, logs mostly on bad days", past_menopause=True, uneven=True),
)
LINKED = (
    World("true link, half the time", link=0.5),
    World("true link, 3 in 10", link=0.3),
    World("past menopause, true link, half", link=0.5, past_menopause=True),
)


def diary(world: World, days: int, rng: random.Random):
    """Logged days, each thing's days and the period starts."""

    starts, day = [], rng.randrange(0, 20)
    while day < days + 30:
        starts.append(day)
        day += rng.randint(26, 31)

    stretch = rng.randrange(0, max(1, days - 60)) if world.bad_stretch else None
    near = set()
    if world.cycle:
        near = {start + offset for start in starts for offset in range(world.cycle[0], world.cycle[1] + 1)}

    things: dict[str, set[int]] = {}
    for name in THINGS:
        on: set[int] = set()
        d = 0
        while d < days:
            rate = 0.05
            if world.worsening:
                rate = 0.02 + 0.14 * d / days
            if d in near:
                rate = 0.2
            if stretch is not None and stretch <= d < stretch + 60:
                rate = max(rate, world.stretch_rate)
            if rng.random() < rate:
                on.update(x for x in range(d, d + rng.choice((1, 1, 2, 3))) if x < days)
                d += 4
            else:
                d += 1
        things[name] = on

    if world.link:
        ordered = sorted(things["t0"])
        for d in ordered:
            stopped = world.link_months is not None and d >= round(world.link_months * 30.4)
            if d - 1 not in things["t0"] and d + 1 < days and not stopped and rng.random() < world.link:
                things["t1"].add(d + 1)

    logged = set(range(days))
    if world.uneven:
        bad = set().union(*things.values())
        logged = {d for d in range(days) if rng.random() < (0.95 if d in bad else 0.55)}
        things = {name: found & logged for name, found in things.items()}
    return sorted(logged), things, [] if world.past_menopause else starts


@dataclass(frozen=True)
class Measured:
    trials: int
    shown_false: int  # diaries in which anything untrue was ever stated, at any look
    found: int  # diaries in which the true pair was stated at the last look
    codes: dict


def measure(world: World, months: int, trials: int, definition: Definition = TEST_DEFINITION, seed: int = 11) -> Measured:
    """Searches each diary again at every look, as an application would."""

    rng = random.Random(seed)
    days = round(months * 30.4)
    shown_false = found = 0
    codes: dict = {}
    for _ in range(trials):
        logged, things, starts = diary(world, days, rng)
        wrong = right = False
        for look in range(1, days // definition.look_days + 1):
            as_of = look * definition.look_days - 1
            result = search(definition, logged, things, starts, (), as_of, past_menopause=world.past_menopause)
            if result.status is not Status.SEARCHED:
                continue
            right = False
            for row in result.results:
                codes[row.code] = codes.get(row.code, 0) + 1
                if row.code is Code.STATED:
                    if world.link and (row.first, row.then) == ("t0", "t1"):
                        right = True
                    else:
                        wrong = True
        shown_false += wrong
        found += right
    return Measured(trials, shown_false, found, codes)


STOPPED = World("past menopause, a link that stopped", link=0.5, past_menopause=True, link_months=36)


def measure_versions(world: World, months: int, trials: int, versions: int, seed: int = 11) -> int:
    """Diaries in which anything untrue was ever stated by any of several near-identical versions, one after another."""

    rng = random.Random(seed)
    days = round(months * 30.4)
    nudges = [{}, {"block_days": 75}, {"min_events": 7, "min_anchor_events": 7}, {"look_days": 165}, {"last_offset": 2},
              {"block_days": 110}, {"look_days": 200}, {"episode_free_days": 2}, {"recent_days": 300}, {"min_events": 9}]
    definitions = [replace(TEST_DEFINITION, version=i + 1, **nudges[i % len(nudges)]) for i in range(versions)]
    bad = 0
    for _ in range(trials):
        logged, things, starts = diary(world, days, rng)
        bad += any(
            row.code is Code.STATED
            for definition in definitions
            for look in range(1, days // definition.look_days + 1)
            for row in search(definition, logged, things, starts, (), look * definition.look_days - 1,
                              past_menopause=world.past_menopause).results
        )
    return bad


def stated_after_it_stopped(total_months: int, trials: int, seed: int = 5) -> int:
    """Diaries in which a link that stopped at 36 months is still stated at the latest look."""

    rng = random.Random(seed)
    days = round(total_months * 30.4)
    still = 0
    for _ in range(trials):
        logged, things, starts = diary(STOPPED, days, rng)
        as_of = (days // TEST_DEFINITION.look_days) * TEST_DEFINITION.look_days - 1
        result = search(TEST_DEFINITION, logged, things, starts, (), as_of, past_menopause=True)
        still += any(row.code is Code.STATED and (row.first, row.then) == ("t0", "t1") for row in result.results)
    return still


def main(trials: int) -> None:
    for world in NOTHING:
        result = measure(world, 24, trials)
        stopped = {code.value: n for code, n in result.codes.items() if code.value.startswith("EXPLAINED")}
        print(f"{world.name:40s} 24 months: shown something false {100 * result.shown_false / trials:5.1f}%  {stopped}")
    for world in LINKED:
        for months in (6, 12, 24):
            result = measure(world, months, trials)
            print(f"{world.name:40s} {months:2d} months: found {100 * result.found / trials:5.1f}%  false {100 * result.shown_false / trials:4.1f}%")


    for world in (w for w in NOTHING if w.past_menopause):
        print(f"{world.name:40s} 24 months, 10 versions: shown something false {100 * measure_versions(world, 24, trials, 10) / trials:5.1f}%")
    for total in (36, 48, 60, 96):
        print(f"a link that stopped at 36 months, searched at {total:3d} months: still stated {100 * stated_after_it_stopped(total, trials) / trials:5.1f}%")


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 300)
