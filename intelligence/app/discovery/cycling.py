"""The search of a woman who records her periods (M11.6 amendment 3, stage S1).

Where a cycle is recorded, two things that both follow it look linked. So the chance that a thing begins on a day is taken
from **her own pattern across her other cycles**: days from the nearest period start, smoothed over neighbouring days,
leaving out the cycle the day is in, and scaled by how active that stretch of time was. A pair passes only if the second
thing began inside the windows after the first more often than that pattern expects (an exact sum of unequal chances), and
then every guard of the search past menopause: correction across all pairs, one allowance for all versions, both halves of
her history, and the recent stretch. Only days inside a recorded cycle of at most a stated length are searched.

**Every setting is an argument** from the approved search definition; this module has no default for any of them.
The only numbers here keep a probability from being exactly nought or one.

What it cannot do: see a cause of whole cycles that nobody records, hormonal treatment or any medicine (which it does not
read), or say why. Tested on invented diaries only: see the evaluation sets.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from fractions import Fraction
from itertools import pairwise

from app.discovery.search import (
    Code,
    Definition,
    Found,
    Search,
    Status,
    alpha_at,
    check,
    onsets,
    version_share,
)

# keeps a chance from being exactly 0 or 1, so that no day is certain: limits on arithmetic, not on meaning
FLOOR = 1e-6
CEILING = 1 - 1e-6
MAX_WIDTH = 3  # a wider smoothing let a strong three-day effect through (research); a statistician is to confirm the bound


@dataclass(frozen=True)
class Cycling:
    smoothing_width: int  # days either side over which her pattern is smoothed, 0 to MAX_WIDTH
    prior_days: int  # how much a day's own pattern leans on her overall rate
    block_prior_events: Fraction  # the same, for how active a stretch of time was
    block_scale_limit: Fraction  # a stretch may scale the chance by at most this, up or down (at least one)
    longest_cycle_days: int  # a longer gap between periods is taken as periods not recorded, and its days are left out
    reach_days: int  # beyond this many days from a period start a day belongs to no part of the cycle
    min_complete_cycles: int


def check_cycling(c: Cycling) -> None:
    if not 0 <= c.smoothing_width <= MAX_WIDTH:
        raise ValueError(f"the smoothing width must be from 0 to {MAX_WIDTH}")
    if c.prior_days < 1 or c.longest_cycle_days < 2 or c.reach_days < 1 or c.min_complete_cycles < 1:
        raise ValueError("lengths and minimums must be at least one")
    if c.block_prior_events <= 0 or c.block_scale_limit < 1:
        raise ValueError("a stretch of time needs a prior above nothing and a limit of at least one")


def upper_tail(chances: Sequence[float], at_least: int) -> float:
    """P(at least `at_least` of independent events happen), each with its own chance."""

    if at_least <= 0:
        return 1.0
    if at_least > len(chances):
        return 0.0
    mass = [1.0] + [0.0] * len(chances)
    for chance in chances:
        for count in range(len(mass) - 1, 0, -1):
            mass[count] = mass[count] * (1 - chance) + mass[count - 1] * chance
        mass[0] *= 1 - chance
    return sum(mass[at_least:])


def place(day: int, starts: Sequence[int], reach: int) -> tuple[int, int | None]:
    """Which period start a day is nearest, and how many days from it, or None when it is further than `reach`."""

    nearest = min(range(len(starts)), key=lambda i: (abs(day - starts[i]), starts[i]))
    offset = day - starts[nearest]
    return nearest, offset if abs(offset) <= reach else None


def baseline(
    days: Sequence[int], placed: Mapping[int, tuple[int, int | None]], began: set[int], c: Cycling, first: int, block_days: int,
) -> dict[int, float]:
    """The chance a thing begins on each day, from her other cycles and the activity of the stretch it falls in."""

    total_days: dict[int | None, int] = {}
    total_began: dict[int | None, int] = {}
    own_days: dict[tuple[int, int | None], int] = {}
    own_began: dict[tuple[int, int | None], int] = {}
    block_days_n: dict[int, int] = {}
    block_began: dict[int, int] = {}
    for day in days:
        group, offset = placed[day]
        total_days[offset] = total_days.get(offset, 0) + 1
        own_days[(group, offset)] = own_days.get((group, offset), 0) + 1
        block = (day - first) // block_days
        block_days_n[block] = block_days_n.get(block, 0) + 1
        if day in began:
            total_began[offset] = total_began.get(offset, 0) + 1
            own_began[(group, offset)] = own_began.get((group, offset), 0) + 1
            block_began[block] = block_began.get(block, 0) + 1
    overall = sum(total_began.values()) / len(days)
    chances: dict[int, float] = {}
    for day in days:
        group, offset = placed[day]
        if offset is None:
            near = [None]
        else:
            near = list(range(offset - c.smoothing_width, offset + c.smoothing_width + 1))
        other_days = sum(total_days.get(k, 0) - own_days.get((group, k), 0) for k in near)
        other_began = sum(total_began.get(k, 0) - own_began.get((group, k), 0) for k in near)
        rate = (other_began + c.prior_days * overall) / (other_days + c.prior_days)
        block = (day - first) // block_days
        scale = (block_began.get(block, 0) + float(c.block_prior_events)) / (block_days_n[block] * overall + float(c.block_prior_events))
        limit = float(c.block_scale_limit)
        chances[day] = min(CEILING, max(FLOOR, rate * min(limit, max(1 / limit, scale))))
    return chances


def profile(days: Sequence[int], placed: Mapping[int, tuple[int, int | None]], began: set[int], c: Cycling) -> tuple[tuple[int, float], ...]:
    """A thing's pattern across her cycles, for showing: how often it begins at each number of days from a period start."""

    seen: dict[int, int] = {}
    count: dict[int, int] = {}
    for day in days:
        offset = placed[day][1]
        if offset is None:
            continue
        seen[offset] = seen.get(offset, 0) + 1
        count[offset] = count.get(offset, 0) + (day in began)
    out = []
    for offset in sorted(seen):
        near = [k for k in range(offset - c.smoothing_width, offset + c.smoothing_width + 1) if k in seen]
        out.append((offset, sum(count[k] for k in near) / sum(seen[k] for k in near)))
    return tuple(out)


def recorded_cycles(starts: Sequence[int], longest: int, first: int, cutoff: int) -> list[tuple[int, int]]:
    """Each stretch from one recorded period start to the next that is no longer than `longest`, inside the days searched."""

    return [(a, b) for a, b in pairwise(starts) if b - a <= longest and a >= first and b <= cutoff]


def search_cycling(
    definition: Definition,
    cycling: Cycling,
    logged: Sequence[int],
    things: Mapping[str, Sequence[int]],
    period_starts: Sequence[int],
    excluded: Sequence[int],
    as_of: int,
) -> Search:
    """Tries every pair on the list for a woman who records her periods, on the records up to the last look that is due."""

    check(definition)
    check_cycling(cycling)
    d, c = definition, cycling
    left_out = set(excluded)
    days = sorted(day for day in set(logged) - left_out if day <= as_of)
    if not days:
        return Search(Status.NOT_YET_DUE)
    first = days[0]
    look = (as_of - first + 1) // d.look_days
    if look == 0:
        return Search(Status.NOT_YET_DUE)
    cutoff = first + look * d.look_days
    span = cutoff - first
    if span < d.min_span_days:
        return Search(Status.TOO_SHORT, look)
    starts = sorted({day for day in period_starts if day <= as_of})
    cycles = recorded_cycles(starts, c.longest_cycle_days, first, cutoff)
    if len(cycles) < c.min_complete_cycles:
        return Search(Status.TOO_FEW_CYCLES, look)
    inside = {day for a, b in cycles for day in range(a, b)}
    covered = sum(b - a for a, b in cycles)
    days = [day for day in days if day < cutoff and day in inside]
    if Fraction(len(days), covered) < d.min_logged_share:
        return Search(Status.LOGGING_TOO_THIN, look)

    placed = {day: place(day, starts, c.reach_days) for day in days}
    searched = set(days)
    began = {name: {day for day in onsets(sorted(found), d.episode_free_days) if day in searched} for name, found in things.items()}
    chances = {name: baseline(days, placed, found, c, first, d.block_days) for name, found in began.items() if found}
    middle = days[len(days) // 2]
    recent_from = cutoff - d.recent_days

    rows = []
    for a, b in d.pairs:
        anchors, events = sorted(began.get(a, ())), sorted(began.get(b, ()))
        enough = b in chances and len(events) >= d.min_events and len(anchors) >= d.min_anchor_events
        window = sorted({day for start in anchors for day in range(start + d.first_offset, start + d.last_offset + 1) if day in searched})
        inside_window = set(window)
        hits = sum(day in inside_window for day in events)
        chance = chances.get(b, {})
        expected = sum(chance[day] for day in window) if enough else 0.0

        def halves(lo: int, hi: int, window=window, events=events, chance=chance, inside_window=inside_window) -> bool:
            days_in = [day for day in window if lo <= day < hi]
            return sum(1 for day in events if lo <= day < hi and day in inside_window) > sum(chance[day] for day in days_in) > 0

        def recently(window=window, events=events, chance=chance, inside_window=inside_window) -> bool:
            there = [day for day in window if day >= recent_from]
            return upper_tail([chance[day] for day in there], sum(1 for day in events if day >= recent_from and day in inside_window)) <= float(d.recent_alpha)

        rows.append((a, b, enough, len(events), hits, len(window), expected, enough and halves(first, middle) and halves(middle, cutoff), enough and recently(),
                     upper_tail([chance[day] for day in window], hits) if enough else 1.0))

    allowed = float(alpha_at(d.alpha, look) * version_share(d.version))
    order = sorted(range(len(rows)), key=lambda i: rows[i][9])
    passed: set[int] = set()
    for rank, i in enumerate(order):
        if rows[i][9] > allowed / (len(rows) - rank):
            break
        passed.add(i)
    results = []
    for i, (a, b, enough, events, hits, window_days, expected, both, current, _) in enumerate(rows):
        if not enough:
            code = Code.TOO_FEW_EVENTS
        elif i not in passed:
            code = Code.NOT_BEYOND_CHANCE
        elif not both:
            code = Code.NOT_IN_BOTH_HALVES
        elif not current:
            code = Code.NOT_SEEN_RECENTLY
        else:
            code = Code.STATED
        results.append(Found(a, b, code, events, hits, len(days), window_days, Fraction(expected).limit_denominator(10**6)))
    shown = {name for row in results if row.code is Code.STATED for name in (row.first, row.then)}
    patterns = {name: profile(days, placed, began[name], c) for name in sorted(shown)}
    return Search(Status.SEARCHED, look, len(d.pairs), tuple(results), first, cutoff, patterns)
