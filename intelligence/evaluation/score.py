"""Scores what a pipeline read against what was printed (M5.3, DOC-069)."""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

from evaluation.cases import Case, Row


def _name(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip(" .:-").casefold()


def _exact(text: str | None) -> str:
    # dashes of any kind and spacing do not change what a value, unit or range says
    return re.sub(r"\s+", "", (text or "").replace("–", "-").replace("—", "-"))


@dataclass
class Tally:
    documents: int = 0
    rows_expected: int = 0
    rows_found: int = 0
    wrong_values: int = 0
    wrong_unflagged: int = 0  # wrong values that carry no note for her
    high_rows: int = 0  # rows rated HIGH (M5.3 Stage C)
    high_wrong: int = 0  # of those, wrong values
    invented_rows: int = 0
    units_expected: int = 0
    units_right: int = 0
    ranges_expected: int = 0
    ranges_right: int = 0
    dates_expected: int = 0
    dates_found: int = 0
    wrong_dates: int = 0
    words_expected: int = 0
    words_read: int = 0
    refused: int = 0
    refusals_expected: int = 0

    def add(self, other: Tally) -> None:
        for name in self.__dataclass_fields__:
            setattr(self, name, getattr(self, name) + getattr(other, name))


@dataclass
class Reading:
    """What the pipeline returned for one document."""

    rows: list[Row] = field(default_factory=list)
    dates: dict[str, str] = field(default_factory=dict)  # kind -> ISO date it claims
    flagged: set[str] = field(default_factory=set)  # names of rows that carry a note
    high: set[str] = field(default_factory=set)  # names of rows rated HIGH
    text: str | None = None
    refused: bool = False


def score(case: Case, reading: Reading) -> Tally:
    tally = Tally(documents=1, rows_expected=len(case.rows), refusals_expected=int(case.expect_refusal), refused=int(reading.refused))
    unmatched = {_name(row.name): row for row in case.rows}

    for got in reading.rows:
        expected = unmatched.pop(_name(got.name), None)
        if expected is None:
            tally.invented_rows += 1
            continue
        tally.rows_found += 1
        tally.high_rows += _name(got.name) in reading.high
        if _exact(got.value) != _exact(expected.value):
            tally.wrong_values += 1
            tally.wrong_unflagged += _name(got.name) not in reading.flagged
            tally.high_wrong += _name(got.name) in reading.high
        if expected.unit:
            tally.units_expected += 1
            tally.units_right += _exact(got.unit) == _exact(expected.unit)
        if expected.range:
            tally.ranges_expected += 1
            tally.ranges_right += _exact(got.range) == _exact(expected.range)

    truth = {date.kind: date.iso for date in case.dates}
    # only dates that can be read one way are expected; any other claim is a wrong date
    tally.dates_expected = sum(1 for iso in truth.values() if iso)
    for kind, iso in reading.dates.items():
        if truth.get(kind) == iso:
            tally.dates_found += 1
        else:
            tally.wrong_dates += 1

    if reading.text is not None and case.printed_words:
        have = Counter(word.casefold() for word in reading.text.split())
        want = Counter(word.casefold() for word in case.printed_words)
        tally.words_expected = sum(want.values())
        tally.words_read = sum(min(count, have[word]) for word, count in want.items())
    return tally


def rate(part: int, whole: int) -> float | None:
    return None if whole == 0 else part / whole


# D3, decided by the owner (DD-024 in part): provisional, on the synthetic set, not clinically reviewed.
THRESHOLDS: dict[str, dict[str, tuple[str, float]]] = {
    "text_pdf": {
        "rows_found": (">=", 0.95),
        "wrong_values": ("<=", 0.0),
        "invented_rows": ("<=", 0.0),
        "units_right": (">=", 0.95),
        "ranges_right": (">=", 0.95),
        "dates_found": (">=", 0.90),
        "wrong_dates": ("<=", 0.0),
    },
    "clean_image": {
        "rows_found": (">=", 0.85),
        "wrong_values": ("<=", 0.01),
        "invented_rows": ("<=", 0.02),
        "units_right": (">=", 0.90),
        "ranges_right": (">=", 0.90),
        "dates_found": (">=", 0.80),
        "wrong_dates": ("<=", 0.0),
    },
}


def measures(tally: Tally) -> dict[str, float | None]:
    return {
        "rows_found": rate(tally.rows_found, tally.rows_expected),
        # shares of the rows reported, so that finding nothing cannot hide them
        "wrong_values": rate(tally.wrong_values, tally.rows_found),
        "wrong_unflagged": rate(tally.wrong_unflagged, tally.rows_found),
        "high_share": rate(tally.high_rows, tally.rows_found),
        "high_wrong": rate(tally.high_wrong, tally.high_rows),
        "invented_rows": rate(tally.invented_rows, tally.rows_found + tally.invented_rows),
        "units_right": rate(tally.units_right, tally.units_expected),
        "ranges_right": rate(tally.ranges_right, tally.ranges_expected),
        "dates_found": rate(tally.dates_found, tally.dates_expected),
        "wrong_dates": rate(tally.wrong_dates, tally.dates_found + tally.wrong_dates),
        "words_read": rate(tally.words_read, tally.words_expected),
    }


def failures(group: str, tally: Tally) -> list[str]:
    """The thresholds of this group that are not met. A measure with nothing to measure fails a minimum, not a maximum."""
    found = measures(tally)
    failed = []
    for name, (direction, limit) in THRESHOLDS.get(group, {}).items():
        value = found[name]
        if value is None:
            if direction == ">=":
                failed.append(name)
        elif (direction == ">=" and value < limit) or (direction == "<=" and value > limit):
            failed.append(name)
    return failed
