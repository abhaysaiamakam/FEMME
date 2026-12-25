"""A confidence level for each extracted row, with the reasons (M5.3 Stage C, DOC-067, D6).

HIGH or LOW from stated signals. It is never a percentage and never an accuracy claim: it says how many checks
the reading passed. Every row, whatever its level, still needs her review and is never confirmed automatically.
"""

from __future__ import annotations

from app.documents.table_reader import RANGE_CELL, is_qualitative, is_unit

# The OCR engine's own word confidence needed for a scanned row to be rated HIGH (0-100).
SCAN_CONFIDENCE_FOR_HIGH = 80.0
RULES_VERSION = "row-confidence/1"


def rate_row(
    *,
    layout: str,
    scanned: bool,
    lowest_word_confidence: float | None,
    value: str,
    unit: str | None,
    reference_range: str | None,
    notes: list[str],
) -> tuple[str, list[str]]:
    """(`HIGH` or `LOW`, the reasons). Any failed check makes it LOW."""
    good: list[str] = []
    bad: list[str] = []
    qualitative = is_qualitative(value)

    if layout == "table":
        good.append("Read from a table whose header names the columns")
    else:
        good.append("Read from a line of text")

    if scanned:
        if lowest_word_confidence is None:
            bad.append("Scanned page; no reading confidence available")
        elif lowest_word_confidence < SCAN_CONFIDENCE_FOR_HIGH:
            bad.append("Scanned page; the scan was hard to read here")
        else:
            good.append("Scanned page; every word read clearly")
    else:
        good.append("Text layer of the document, not a scan")

    if qualitative:
        good.append("Result is a stated finding, not a number")
    elif unit is None:
        bad.append("No unit printed")
    elif is_unit(unit):
        good.append("Unit is written like a unit")
    else:
        bad.append("The unit column holds text that does not look like a unit")

    if reference_range is None:
        if layout == "line" and not qualitative:
            bad.append("Read from a line, with no reference range to check it against")
        else:
            good.append("No reference range printed")
    elif RANGE_CELL.match(reference_range.strip()):
        good.append("Reference range is a plain interval")
    else:
        bad.append("Reference range is not a plain interval")

    bad.extend(notes)
    return ("LOW" if bad else "HIGH"), (bad + good if bad else good)
