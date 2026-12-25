"""A held-out set of invented diaries for the search of women who record periods (M11.6 amendment 3, stage S1).

**Synthetic only, written before the method was built and not changed after the first run.** It was written by the author of the
code, so it is **not** the independent evaluation the amendment requires; it is a fixed set the settings were not tuned on.
Every world, its size and its trial count are set here; the settings of the method come from the amendment's research and are
not adjusted. Results, good or bad, are published as they come.

    python -m evaluation.cycling_worlds_held_out 200
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field

THINGS = tuple(f"t{i}" for i in range(12))
PAIRS = (("t0", "t1"), *((f"t{i}", f"t{i + 1}") for i in range(1, 11)), *((f"t{i}", f"t{i + 2}") for i in range(9)))


@dataclass(frozen=True)
class World:
    name: str
    shared: tuple[int, int] | None = None  # days from the period start (negative: before it) on which every thing is likelier
    shared_rate: float = 0.4
    base_rate: float = 0.04
    lengths: tuple[int, int] = (26, 31)
    lengthening: bool = False  # cycles drift from about 28 to about 34 days over the diary
    share_of_cycles: float = 1.0  # the shared effect is present in this share of cycles
    missing_periods: float = 0.0  # share of periods she did not record
    no_periods_between: tuple[int, int] | None = None  # months with no periods recorded, as after a birth
    gap_rate: float | None = None  # how common everything is during that gap
    logging: float = 1.0  # share of quiet days she logs
    worsening: bool = False
    step_month: int | None = None  # everything 3 times as common from this month on
    link: float = 0.0  # chance that t1 begins the day after t0 begins: the one true pair
    link_months: int | None = None  # the link stops after this many months
    months: int = 24


def make(world: World, rng: random.Random):
    days = round(world.months * 30.4)
    starts, day = [], rng.randrange(0, 20)
    while day < days + 40:
        starts.append(day)
        low, high = world.lengths
        if world.lengthening:
            drift = round(6 * day / days)
            low, high = low + drift, high + drift
        day += rng.randint(low, high)
    hot: set[int] = set()
    if world.shared:
        for start in starts:
            if rng.random() < world.share_of_cycles:
                hot.update(start + offset for offset in range(world.shared[0], world.shared[1] + 1))
    gap = None
    if world.no_periods_between:
        gap = (round(world.no_periods_between[0] * 30.4), round(world.no_periods_between[1] * 30.4))
    things: dict[str, set[int]] = {}
    for name in THINGS:
        found: set[int] = set()
        d = 0
        while d < days:
            rate = world.shared_rate if d in hot else world.base_rate
            if world.worsening:
                rate += 0.12 * d / days
            if world.step_month is not None and d >= round(world.step_month * 30.4):
                rate *= 3
            if gap and gap[0] <= d < gap[1] and world.gap_rate is not None:
                rate = world.gap_rate
            if rng.random() < rate:
                found.update(x for x in range(d, d + rng.choice((1, 1, 2))) if x < days)
                d += 3
            else:
                d += 1
        things[name] = found
    if world.link:
        for d in sorted(things["t0"]):
            stopped = world.link_months is not None and d >= round(world.link_months * 30.4)
            if d - 1 not in things["t0"] and d + 1 < days and not stopped and rng.random() < world.link:
                things["t1"].add(d + 1)
    recorded = [start for start in starts if rng.random() >= world.missing_periods]
    if gap:
        recorded = [start for start in recorded if not gap[0] <= start < gap[1]]
    anything = set().union(*things.values())
    logged = [d for d in range(days) if d in anything or rng.random() < world.logging]
    return logged, {name: found & set(logged) for name, found in things.items()}, recorded, days


NOTHING = (
    World("both follow the last days before the period (4 days)", shared=(-5, -2), shared_rate=0.35),
    World("both follow days 5 and 6 of the cycle", shared=(5, 6), shared_rate=0.45),
    World("one day only, the day after the period starts", shared=(1, 1), shared_rate=0.5),
    World("a long effect, ten days before the period", shared=(-10, -1), shared_rate=0.25),
    World("irregular cycles, 21 to 45 days, with a shared effect", shared=(-2, 0), shared_rate=0.4, lengths=(21, 45)),
    World("cycles that lengthen from 28 to 34 days, shared effect", shared=(-2, 0), shared_rate=0.4, lengthening=True),
    World("a quarter of periods not recorded, shared effect", shared=(-2, 0), shared_rate=0.4, missing_periods=0.25),
    World("the shared effect in only a third of cycles", shared=(-2, 0), shared_rate=0.5, share_of_cycles=0.33),
    World("everything slowly getting commoner, shared effect", shared=(-2, 0), shared_rate=0.3, worsening=True),
    World("logging 60% of quiet days, shared effect", shared=(-2, 0), shared_rate=0.4, logging=0.6),
    World("no periods recorded for 6 months, everything commoner then", shared=(-2, 0), shared_rate=0.3, no_periods_between=(8, 14), gap_rate=0.2),
    World("everything three times as common after month 12, shared effect", shared=(-2, 0), shared_rate=0.3, step_month=12),
    World("nothing at all", shared=None),
)


@dataclass(frozen=True)
class Real:
    name: str
    world: World
    months: tuple[int, ...] = (12, 24, 36)


REAL = (
    Real("a real link, nothing shared", World("link", link=0.5)),
    Real("a real link beside a strong shared effect", World("link", shared=(-2, 0), shared_rate=0.4, link=0.5)),
    Real("a real link, irregular cycles and a shared effect", World("link", shared=(-2, 0), shared_rate=0.4, lengths=(21, 45), link=0.5)),
)
STOPPED = World("a link that stopped at 36 months, shared effect", shared=(-2, 0), shared_rate=0.4, link=0.5, link_months=36)


def trials(world: World, count: int, seed: int):
    rng = random.Random(seed)
    for _ in range(count):
        yield make(world, rng)


@dataclass
class Tally:
    shown: int = 0
    found: int = 0
    detail: dict = field(default_factory=dict)
