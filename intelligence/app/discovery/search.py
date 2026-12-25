"""Which pairs on an approved list keep happening together in one person's records (M11.6 stage A; plan D2, D3, D5, D6).

A pair is "B begins within a few days of A beginning". **Every pair on the list is tried and every one counts against the
others**, so trying more makes each harder to pass. Days are numbers, things are keys: nothing here knows what they are.
**Every setting is an argument** from the approved search definition; this module has no default for any of them.

The test is exact. Under "A tells nothing about B", each onset of B falls in A's window with a chance equal to the share of
**logged** days that window covers, taken separately within each stratum: days at the same distance from a period, and
days of the same stretch of time. So a period, or a bad few months, that brings both on is not read as a link between
them. A day with nothing logged is unknown and is not counted.

**Past menopause** (amendment 1) there is no period to compare against, so that one check is left out: only when she
is recorded as past menopause, which the caller states and this module never works out, and only for days after any
period she has recorded. Every other guard stays.

**One allowance for all versions of a definition** (amendment 2, B3): a new version is not a new question, so the v-th
version may spend only 1/(v(v+1)) of it, and every version there will ever be adds up to at most the whole.

**Still happening** (B4): a pair must also pass a plain test in the most recent stretch, so that a link that stopped long
ago is not stated as if it were current.

Four things it cannot do: see a shared cause that is neither the period nor a long stretch of time; say which came first
in the body rather than in the diary; say why; or say anything about a pair that is not on the list.
"""

from __future__ import annotations

from bisect import bisect_left, bisect_right
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from enum import Enum
from fractions import Fraction
from math import comb

from app.cross_condition.methods import holm_adjusted

# Limits on computing cost, not on meaning.
MAX_PAIRS_SEARCHED = 60
MAX_DAYS = 3660  # ten years
MAX_EVENTS = 1200


class Code(str, Enum):
    STATED = "STATED"
    TOO_FEW_EVENTS = "TOO_FEW_EVENTS"
    NOT_BEYOND_CHANCE = "NOT_BEYOND_CHANCE"
    EXPLAINED_BY_CYCLE = "EXPLAINED_BY_CYCLE"
    EXPLAINED_BY_TIME = "EXPLAINED_BY_TIME"
    NOT_IN_BOTH_HALVES = "NOT_IN_BOTH_HALVES"
    NOT_SEEN_RECENTLY = "NOT_SEEN_RECENTLY"


class Status(str, Enum):
    SEARCHED = "SEARCHED"
    NOT_YET_DUE = "NOT_YET_DUE"
    TOO_SHORT = "TOO_SHORT"
    LOGGING_TOO_THIN = "LOGGING_TOO_THIN"
    CYCLE_CHECK_NOT_POSSIBLE = "CYCLE_CHECK_NOT_POSSIBLE"
    TOO_FEW_CYCLES = "TOO_FEW_CYCLES"
    TOO_LARGE = "TOO_LARGE"


@dataclass(frozen=True)
class Definition:
    pairs: tuple[tuple[str, str], ...]
    first_offset: int  # B's window starts this many days after A's onset
    last_offset: int  # and ends this many days after it
    episode_free_days: int  # this many days without it, and the next one is a new onset
    alpha: Fraction  # the chance allowed of showing anything false, over every look there will ever be
    look_days: int  # the search looks again only at multiples of this
    min_span_days: int
    min_logged_share: Fraction
    min_events: int  # onsets of B
    min_anchor_events: int  # onsets of A
    min_period_starts: int
    cycle_edges: tuple[int, ...]  # days from the nearest period start at which one stratum ends and the next begins
    block_days: int
    version: int  # which approved version of the definition this is, counted from one by the registry
    recent_days: int  # the most recent stretch a pair must still be seen in ...
    recent_alpha: Fraction  # ... and the chance it may be there by luck


@dataclass(frozen=True)
class Found:
    first: str
    then: str
    code: Code
    events: int  # onsets of B on logged days
    hits: int  # of those, how many fell in A's window
    days: int  # logged days
    window_days: int  # of those, how many A's windows cover
    expected: Fraction = Fraction(0)  # how many the thing's own pattern across her cycles expected in the windows (cycling only)


@dataclass(frozen=True)
class Search:
    status: Status
    look: int = 0
    pairs_searched: int = 0
    results: tuple[Found, ...] = ()
    first_day: int = 0  # the records searched run from this day ...
    end_day: int = 0  # ... up to, and not including, this one
    patterns: Mapping[str, tuple[tuple[int, float], ...]] = field(default_factory=dict)  # cycling only: a thing's pattern across her cycles


def check(definition: Definition) -> None:
    d = definition
    if not d.pairs or len(set(d.pairs)) != len(d.pairs) or any(a == b for a, b in d.pairs):
        raise ValueError("pairs must be distinct and of two different things")
    if not 0 <= d.first_offset <= d.last_offset:
        raise ValueError("the window must start on or after the first day and end after it starts")
    if not 0 < d.alpha <= Fraction(1, 2):
        raise ValueError("alpha must be above 0 and at most one half")
    if not 0 < d.min_logged_share <= 1:
        raise ValueError("a logging minimum of nothing is not allowed")
    positive = (d.episode_free_days, d.look_days, d.min_span_days, d.min_events, d.min_anchor_events, d.min_period_starts, d.block_days)
    if any(value < 1 for value in positive):
        raise ValueError("minimums and lengths must be at least one")
    if d.version < 1 or d.recent_days < 1 or not 0 < d.recent_alpha <= Fraction(1, 2):
        raise ValueError("the version, and the recent stretch and its level, must be stated")
    if not d.cycle_edges or list(d.cycle_edges) != sorted(set(d.cycle_edges)):
        raise ValueError("the cycle check needs its edges, in order")


def onsets(days: Sequence[int], free: int) -> list[int]:
    """The first day of each spell: a day with none of it on the `free` days before."""

    ordered = sorted(set(days))
    return [day for i, day in enumerate(ordered) if i == 0 or day - ordered[i - 1] > free]


def alpha_at(alpha: Fraction, look: int) -> Fraction:
    """The share of the allowance the k-th look may spend. The shares of all looks, however many, add up to `alpha`."""

    return alpha / (look * (look + 1))


def version_share(version: int) -> Fraction:
    """The part of the allowance the v-th version of a definition may spend. All versions add up to at most one."""

    return Fraction(1, version * (version + 1))


def stratified_tail(hits: int, strata: Sequence[tuple[int, int, int]]) -> Fraction:
    """P(at least `hits` onsets in the window) when each stratum's onsets fall there with its own share of days.
    `strata` holds (onsets, window days, logged days) for each."""

    weights = [1]
    total = 1
    for events, inside, days in strata:
        if events == 0:
            continue
        outside = days - inside
        own = [comb(events, k) * inside**k * outside ** (events - k) for k in range(events + 1)]
        combined = [0] * (len(weights) + events)
        for i, a in enumerate(weights):
            for k, b in enumerate(own):
                combined[i + k] += a * b
        weights = combined
        total *= days**events
    return Fraction(sum(weights[max(0, hits) :]), total)


def _stratum_of(day: int, starts: Sequence[int], edges: Sequence[int]) -> int:
    """Which part of the cycle a day is in, by its distance from the nearest recorded period start."""

    at = bisect_left(starts, day)
    nearest = min(starts[max(0, at - 1) : at + 1], key=lambda start: abs(day - start))
    return bisect_right(edges, day - nearest)


def search(
    definition: Definition,
    logged: Sequence[int],
    things: Mapping[str, Sequence[int]],
    period_starts: Sequence[int],
    excluded: Sequence[int],
    as_of: int,
    past_menopause: bool = False,
) -> Search:
    """Tries every pair on the list, on the records up to the last look that is due. `excluded` days (a recorded
    pregnancy) count for nothing. The same records give the same answer."""

    check(definition)
    d = definition
    left_out = set(excluded)
    starts = sorted({day for day in period_starts if day <= as_of})
    days = sorted(day for day in set(logged) - left_out if day <= as_of)
    if past_menopause and starts:
        # only the days clear of her last recorded period: the earlier ones had a cycle that this would not check
        days = [day for day in days if day - starts[-1] >= max(d.cycle_edges[-1], 1)]
    if not days:
        return Search(Status.NOT_YET_DUE)
    first = days[0]
    look = (as_of - first + 1) // d.look_days
    if look == 0:
        return Search(Status.NOT_YET_DUE)
    cutoff = first + look * d.look_days  # nothing from this day on is used until the next look
    span = cutoff - first
    days = [day for day in days if day < cutoff]
    if span < d.min_span_days:
        return Search(Status.TOO_SHORT, look)
    if Fraction(len(days), span) < d.min_logged_share:
        return Search(Status.LOGGING_TOO_THIN, look)
    if not past_menopause and sum(1 for start in starts if first <= start < cutoff) < d.min_period_starts:
        return Search(Status.CYCLE_CHECK_NOT_POSSIBLE, look)
    if len(d.pairs) > MAX_PAIRS_SEARCHED or span > MAX_DAYS or sum(map(len, things.values())) > MAX_EVENTS * 10:
        return Search(Status.TOO_LARGE, look)

    cycle = {day: 0 if past_menopause else _stratum_of(day, starts, d.cycle_edges) for day in days}
    block = {day: (day - first) // d.block_days for day in days}
    both = {day: (block[day], cycle[day]) for day in days}
    begins = {name: [day for day in onsets(list(found), d.episode_free_days) if day in cycle] for name, found in things.items()}
    if any(len(found) > MAX_EVENTS for found in begins.values()):
        return Search(Status.TOO_LARGE, look)
    middle = days[len(days) // 2]

    def strata(of: Mapping[int, object], inside: set[int], events: Sequence[int]) -> list[tuple[int, int, int]]:
        table: dict[object, list[int]] = {}
        for day in days:
            row = table.setdefault(of[day], [0, 0, 0])
            row[2] += 1
            row[1] += day in inside
        for day in events:
            table[of[day]][0] += 1
        return [(row[0], row[1], row[2]) for row in table.values()]

    def leans(inside: set[int], events: Sequence[int], low: int, high: int) -> bool:
        part = [day for day in days if low <= day < high]
        mine = [day for day in events if low <= day < high]
        if not mine:
            return False
        return sum(day in inside for day in mine) * len(part) > sum(day in inside for day in part) * len(mine)

    def recently(inside: set[int], events: Sequence[int]) -> bool:
        part = [day for day in days if day >= cutoff - d.recent_days]
        mine = [day for day in events if day >= cutoff - d.recent_days]
        window = sum(day in inside for day in part)
        hits = sum(day in inside for day in mine)
        return bool(part) and stratified_tail(hits, [(len(mine), window, len(part))]) <= d.recent_alpha

    counted: list[tuple[str, str, int, int, int, bool, bool]] = []
    plain: list[Fraction] = []
    by_cycle: list[Fraction] = []
    full: list[Fraction] = []
    for a, b in d.pairs:
        anchors, events = begins.get(a, []), begins.get(b, [])
        inside = {
            day
            for anchor in anchors
            for day in range(anchor + d.first_offset, anchor + d.last_offset + 1)
            if day in cycle
        }
        hits = sum(day in inside for day in events)
        enough = len(events) >= d.min_events and len(anchors) >= d.min_anchor_events
        halves = enough and leans(inside, events, first, middle) and leans(inside, events, middle, cutoff)
        counted.append((a, b, len(events), hits, len(inside), halves, enough and recently(inside, events)))
        # a pair without enough to judge still counts as tried: it keeps its place in the correction
        plain.append(stratified_tail(hits, [(len(events), len(inside), len(days))]) if enough else Fraction(1))
        by_cycle.append(stratified_tail(hits, strata(cycle, inside, events)) if enough else Fraction(1))
        full.append(stratified_tail(hits, strata(both, inside, events)) if enough else Fraction(1))

    allowed = alpha_at(d.alpha, look) * version_share(d.version)
    passed = [[value <= allowed for value in holm_adjusted(values)] for values in (plain, by_cycle, full)]
    results = []
    for i, (a, b, events, hits, window, halves, current) in enumerate(counted):
        if events < d.min_events or len(begins.get(a, [])) < d.min_anchor_events:
            code = Code.TOO_FEW_EVENTS
        elif not passed[0][i]:
            code = Code.NOT_BEYOND_CHANCE
        elif not passed[1][i]:
            code = Code.EXPLAINED_BY_CYCLE
        elif not passed[2][i]:
            code = Code.EXPLAINED_BY_TIME
        elif not halves:
            code = Code.NOT_IN_BOTH_HALVES
        elif not current:
            code = Code.NOT_SEEN_RECENTLY
        else:
            code = Code.STATED
        results.append(Found(a, b, code, events, hits, len(days), window))
    return Search(Status.SEARCHED, look, len(d.pairs), tuple(results), first, cutoff)
