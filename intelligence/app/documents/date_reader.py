"""Collection and report dates, as printed (M5.3 Stage C, DOC-024, D9, D10).

A date is read only after a label that says what it is. It is turned into a calendar date only when the
printed text can be read one way. 03/04/2026 can be 3 April or 4 March, so it is shown as printed with both
readings and nothing is chosen for her. The printed text is always kept.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date

MONTHS = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3, "apr": 4, "april": 4, "may": 5,
    "jun": 6, "june": 6, "jul": 7, "july": 7, "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}
MONTH = "|".join(sorted(MONTHS, key=len, reverse=True))

NUMERIC = r"\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{4}"
NAMED_DAY_FIRST = rf"\d{{1,2}}(?:st|nd|rd|th)?[\s.-]+(?:{MONTH})\.?[\s,.-]+\d{{4}}"
NAMED_MONTH_FIRST = rf"(?:{MONTH})\.?\s+\d{{1,2}}(?:st|nd|rd|th)?,?\s+\d{{4}}"
ISO = r"\d{4}-\d{1,2}-\d{1,2}"
DATE_TEXT = rf"(?:{ISO}|{NUMERIC}|{NAMED_DAY_FIRST}|{NAMED_MONTH_FIRST})"

LABELS = {
    "COLLECTED": r"(?:sample\s+|specimen\s+|date\s+of\s+)?(?:collected|collection(?:\s+date)?|drawn|sampling(?:\s+date)?)(?:\s+on|\s+date|\s+at)?",
    "REPORTED": r"(?:date\s+of\s+report|report(?:ed|ing)?(?:\s+date|\s+on|\s+at)?|released)",
}
LABEL_ANYWHERE = re.compile(
    "(?P<label>" + "|".join(f"(?P<{kind}>{pattern})" for kind, pattern in LABELS.items()) + rf")\s*[:\-]?\s*(?P<date>{DATE_TEXT})",
    re.IGNORECASE,
)
MIN_YEAR, MAX_YEAR = 1990, 2100


@dataclass
class FoundDate:
    kind: str  # COLLECTED or REPORTED
    printed: str  # exactly as printed
    iso: str | None  # a calendar date, only when the printed text has one reading
    readings: list[str] = field(default_factory=list)  # both readings when it has two
    source_page: int = 1
    evidence: str = ""
    note: str | None = None


def _valid(year: int, month: int, day: int) -> str | None:
    if not (MIN_YEAR <= year <= MAX_YEAR):
        return None
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def interpret(printed: str) -> tuple[str | None, list[str], str | None]:
    """(date, readings, note): the date when there is exactly one reading, both readings when there are two."""
    text = re.sub(r"\s+", " ", printed.strip())
    iso = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", text)
    if iso:
        year, month, day = (int(part) for part in iso.groups())
        result = _valid(year, month, day)
        return result, [], None if result else "Not a calendar date."
    numeric = re.fullmatch(r"(\d{1,2}) ?[/.-] ?(\d{1,2}) ?[/.-] ?(\d{4})", text)
    if numeric:
        first, second, year = (int(part) for part in numeric.groups())
        day_first, month_first = _valid(year, second, first), _valid(year, first, second)
        if day_first and month_first and first != second:
            return None, sorted({day_first, month_first}), "The printed date can be read two ways; it is not chosen for you."
        result = day_first or month_first
        return result, [], None if result else "Not a calendar date."
    named = re.fullmatch(rf"(\d{{1,2}})(?:st|nd|rd|th)?[\s.-]+({MONTH})\.?[\s,.-]+(\d{{4}})", text, re.IGNORECASE)
    if named:
        result = _valid(int(named.group(3)), MONTHS[named.group(2).lower()], int(named.group(1)))
        return result, [], None if result else "Not a calendar date."
    reverse = re.fullmatch(rf"({MONTH})\.? (\d{{1,2}})(?:st|nd|rd|th)?,? (\d{{4}})", text, re.IGNORECASE)
    if reverse:
        result = _valid(int(reverse.group(3)), MONTHS[reverse.group(1).lower()], int(reverse.group(2)))
        return result, [], None if result else "Not a calendar date."
    return None, [], "The date could not be read."


def read_dates(pages: list[tuple[int, list[str]]]) -> list[FoundDate]:
    """At most one date of each kind. If the document prints two different ones for a kind, none is chosen."""
    found: dict[str, list[FoundDate]] = {"COLLECTED": [], "REPORTED": []}
    for page_number, lines in pages:
        for raw in lines:
            line = re.sub(r"\s+", " ", raw).strip()
            for match in LABEL_ANYWHERE.finditer(line):
                kind = "COLLECTED" if match.group("COLLECTED") else "REPORTED"
                printed = re.sub(r"\s+", " ", match.group("date")).strip()
                if len(printed) > 40:
                    continue
                iso, readings, note = interpret(printed)
                found[kind].append(FoundDate(kind, printed, iso, readings, page_number, line[:240], note))
    result: list[FoundDate] = []
    for kind, items in found.items():
        if not items:
            continue
        first = items[0]
        if any((other.iso, other.readings) != (first.iso, first.readings) or other.printed != first.printed for other in items[1:]):
            # printed twice with different dates: she is shown the first as printed, and nothing is decided
            first = FoundDate(kind, first.printed, None, [], first.source_page, first.evidence, "The document prints more than one date here; none is chosen.")
        result.append(first)
    return result
