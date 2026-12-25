"""Reads laboratory result rows from word positions (M5.3 Stage B, DOC-025..027).

Words with their boxes are grouped into rows and cells; a header row names the columns. A result
is read from its column, never guessed from where a number happens to sit. The printed text of
every cell is kept as printed: nothing is converted, repaired or invented. A row that cannot be
read with certainty is left out and counted, so that it is reported and never silently wrong.
"""

from __future__ import annotations

import difflib
import re
from dataclasses import dataclass, field
from itertools import pairwise
from statistics import median

# A page with more words than this is not read by position (a hostile or broken file); its text is read as lines.
MAX_WORDS_PER_PAGE = 20_000
# What the backend accepts for each field (its validator refuses the whole extraction for a longer one), so a
# hostile cell can only cost that row, never the document.
MAX_NAME, MAX_UNIT, MAX_RANGE = 255, 100, 255
# A word the OCR engine itself is unsure of is marked for her, never trusted quietly.
LOW_WORD_CONFIDENCE = 60.0
NUMBER = r"[<>≤≥]?\s*-?\d+(?:[.,]\d+)?"
VALUE_CELL = re.compile(rf"^(?P<value>{NUMBER})\s*(?P<flag>H|L|HIGH|LOW|\*)?$", re.IGNORECASE)
RANGE_CELL = re.compile(
    r"^(?:-?\d+(?:[.,]\d+)?\s*(?:-|–|—|to)\s*-?\d+(?:[.,]\d+)?|[<>≤≥]=?\s*-?\d+(?:[.,]\d+)?|up to\s*\d+(?:[.,]\d+)?)$",
    re.IGNORECASE,
)
RANGE_AT_START = re.compile(r"^\s*(?:-|–|—|\bto\b)\s*\d", re.IGNORECASE)
QUALITATIVE = {
    "negative", "positive", "reactive", "non reactive", "non-reactive", "nonreactive", "nil", "absent",
    "present", "normal", "trace", "detected", "not detected", "+", "++", "+++", "borderline",
}
FLAGS = {"H", "L", "HIGH", "LOW", "ABNORMAL", "*"}
UNIT_WORDS = {"fl", "pg", "g", "mg", "ng", "ug", "µg", "μg", "mm", "mmhg", "sec", "s", "min", "iu", "u", "mEq".lower(), "cells", "lakh", "million"}
UNIT_SHAPE = re.compile(r"^(?:[A-Za-zµμ%][A-Za-zµμ0-9%/^.*·-]{0,23}|\d+[\^*]\d+/[A-Za-zµμ]+)$")

HEADER_WORDS = {
    "name": ("test", "tests", "name", "investigation", "investigations", "parameter", "analyte", "description"),
    "value": ("result", "results", "value", "observed", "observation"),
    "unit": ("unit", "units"),
    "range": ("reference", "normal", "biological", "interval", "ref"),
    "flag": ("flag", "flags", "status", "remark", "remarks"),
}


@dataclass(frozen=True)
class Word:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str
    line: str | None = None  # the OCR engine's own line, which follows a skewed page
    conf: float | None = None  # the OCR engine's own 0-100 reading confidence for the word

    @property
    def height(self) -> float:
        return max(self.y1 - self.y0, 1.0)


@dataclass
class Cell:
    text: str
    x0: float
    x1: float
    conf: float | None = None


@dataclass
class ReadRow:
    name: str
    value: str
    unit: str | None
    reference_range: str | None
    flag: str | None
    evidence: str
    notes: list[str] = field(default_factory=list)
    lowest_confidence: float | None = None


@dataclass
class PageReading:
    rows: list[ReadRow] = field(default_factory=list)
    left_out: int = 0  # lines that looked like results but could not be read with certainty
    has_header: bool = False


FAR_OUTSIDE_NOTE = (
    "This result is far outside its printed reference range; a decimal point or digit may have been "
    "misread. Check it against the document."
)


def far_outside_range(value: str, reference_range: str | None) -> bool:
    """True when a number printed as a plain interval and the value differ by a factor of five or more.

    It does not say the value is wrong (extreme results exist); it says a scan misreading is a reason to look.
    """
    if not reference_range:
        return False
    limits = re.findall(r"\d+(?:[.,]\d+)?", reference_range)
    shown = re.search(r"\d+(?:[.,]\d+)?", value)
    if len(limits) != 2 or not shown:
        return False
    low, high = (float(limit.replace(",", ".")) for limit in limits)
    number = float(shown.group(0).replace(",", "."))
    return (high > 0 and number > 5 * high) or (low > 0 and 0 < number < low / 5)


def is_unit(text: str) -> bool:
    """A printed unit looks like one: a slash, a percent sign or a short measurement word. It is never converted here."""
    word = text.strip()
    if not UNIT_SHAPE.match(word):
        return False
    return "/" in word or "%" in word or "^" in word or word.lower() in UNIT_WORDS


def is_qualitative(text: str) -> bool:
    return re.sub(r"\s+", " ", text.strip()).lower() in QUALITATIVE


def _rows_of_words(words: list[Word]) -> list[list[Word]]:
    if not words:
        return []
    if all(word.line is not None for word in words):
        by_line: dict[str, list[Word]] = {}
        for word in words:
            by_line.setdefault(word.line or "", []).append(word)
        groups = list(by_line.values())
    else:
        tolerance = 0.6 * median(word.height for word in words)
        groups, centre, total = [], None, 0.0
        for word in sorted(words, key=lambda w: (w.y0 + w.y1) / 2):
            middle = (word.y0 + word.y1) / 2
            if centre is not None and abs(middle - centre) <= tolerance:
                groups[-1].append(word)
                total += middle
                centre = total / len(groups[-1])
            else:
                groups.append([word])
                total = middle
                centre = middle
    return sorted((sorted(group, key=lambda w: w.x0) for group in groups), key=lambda g: sum((w.y0 + w.y1) / 2 for w in g) / len(g))


def _lowest(values: list[float | None]) -> float | None:
    known = [value for value in values if value is not None]
    return min(known) if known else None


def lines_from_words(words: list[Word]) -> list[tuple[str, float | None]]:
    """Reading-order lines, with the lowest word confidence of each, every cell of a row on one line."""
    return [(" ".join(word.text for word in row), _lowest([word.conf for word in row])) for row in _rows_of_words(words)]


def _cells(row: list[Word], gap: float) -> list[Cell]:
    cells: list[Cell] = []
    for word in row:
        if cells and word.x0 - cells[-1].x1 <= gap:
            cells[-1].text += " " + word.text
            cells[-1].x1 = max(cells[-1].x1, word.x1)
            cells[-1].conf = _lowest([cells[-1].conf, word.conf])
        else:
            cells.append(Cell(word.text, word.x0, word.x1, word.conf))
    return cells


def _close(word: str, options: tuple[str, ...]) -> bool:
    return any(word == option or difflib.SequenceMatcher(None, word, option).ratio() >= 0.82 for option in options)


def classify_header_cell(text: str) -> str | None:
    tokens = re.findall(r"[a-z]+", text.lower())
    if not tokens or len(tokens) > 4:
        return None
    for kind in ("range", "unit", "flag", "value", "name"):
        if any(_close(token, HEADER_WORDS[kind]) for token in tokens):
            return kind
    return None


def _header(cells_by_row: list[list[Cell]]) -> tuple[int, dict[str, Cell]] | None:
    for index, cells in enumerate(cells_by_row):
        found: dict[str, Cell] = {}
        for cell in cells:
            kind = classify_header_cell(cell.text)
            if kind and kind not in found:
                found[kind] = cell
        if "name" in found and "value" in found and len(found) >= 2 and len(found) >= len(cells) - 1:
            return index, found
    return None


def _assign(cell: Cell, columns: dict[str, Cell]) -> tuple[str, bool]:
    """The column whose header the cell lines up with, and whether that is clear-cut."""
    def distance(header: Cell) -> float:
        return min(abs(cell.x0 - header.x0), abs(cell.x1 - header.x1), abs((cell.x0 + cell.x1) / 2 - (header.x0 + header.x1) / 2))

    ranked = sorted(columns, key=lambda kind: distance(columns[kind]))
    best = distance(columns[ranked[0]])
    clear = len(ranked) == 1 or distance(columns[ranked[1]]) >= 1.6 * best + 4
    return ranked[0], clear


def _read_row(cells: list[Cell], columns: dict[str, Cell]) -> tuple[ReadRow | None, bool]:
    """Returns the row, and whether the line looked like a result row even if it was left out."""
    by_column: dict[str, list[str]] = {}
    confidence: list[float | None] = []
    clear = True
    for cell in cells:
        kind, sure = _assign(cell, columns)
        clear &= sure
        by_column.setdefault(kind, []).append(cell.text)
        if kind in ("name", "value", "unit"):
            confidence.append(cell.conf)
    name = " ".join(by_column.get("name", [])).strip(" .:-")
    value_text = " ".join(by_column.get("value", [])).strip()
    looked_like_result = bool(value_text) and (bool(VALUE_CELL.match(value_text)) or is_qualitative(value_text))
    if not name or not value_text or not looked_like_result:
        return None, looked_like_result
    if not clear or len(by_column.get("value", [])) != 1:
        return None, True
    unit_cell = " ".join(by_column.get("unit", [])).strip()
    range_cell = " ".join(by_column.get("range", [])).strip()
    if len(name) > MAX_NAME or len(unit_cell) > MAX_UNIT or len(range_cell) > MAX_RANGE:
        return None, True
    match = VALUE_CELL.match(value_text)
    flag = None
    if match:
        value, flag = match.group("value").strip(), match.group("flag")
    else:
        value = value_text
    unit_text = " ".join(by_column.get("unit", [])).strip()
    range_text = " ".join(by_column.get("range", [])).strip()
    flag_text = " ".join(by_column.get("flag", [])).strip().upper()
    notes: list[str] = []
    if unit_text and not is_unit(unit_text):
        notes.append("The unit column holds text that does not look like a unit; it is kept as printed.")
    if range_text and not RANGE_CELL.match(range_text):
        notes.append("The reference-range column holds text that is not a plain interval; it is kept as printed.")
    lowest = _lowest(confidence)
    if lowest is not None and lowest < LOW_WORD_CONFIDENCE:
        notes.append("The scan was hard to read here; check this row against the document.")
    flag = flag_text if flag_text in FLAGS else (flag.upper() if flag else None)
    return (
        ReadRow(name, value, unit_text or None, range_text or None, flag, "  ".join(cell.text for cell in cells), notes, lowest),
        True,
    )


def read_table(words: list[Word]) -> PageReading:
    """Reads a page that has a results header. Without one, `has_header` is False and nothing is read."""
    reading = PageReading()
    rows = _rows_of_words(words)
    if not rows:
        return reading
    gap = 1.0 * median(word.height for word in words)
    cells_by_row = [_cells(row, gap) for row in rows]
    located = _header(cells_by_row)
    if located is None:
        return reading
    reading.has_header = True
    start, columns = located
    centres = [sum((w.y0 + w.y1) / 2 for w in row) / len(row) for row in rows]
    pitches = [b - a for a, b in pairwise(centres) if b - a > 0]
    pitch = median(pitches) if pitches else 0.0
    previous: ReadRow | None = None
    previous_at = -1
    for index in range(start + 1, len(rows)):
        cells = cells_by_row[index]
        row, looked = _read_row(cells, columns)
        if row is not None:
            reading.rows.append(row)
            previous, previous_at = row, index
            continue
        only_name = len(cells) == 1 and classify_header_cell(cells[0].text) is None and not re.search(r"\d", cells[0].text)
        close = pitch > 0 and centres[index] - centres[index - 1] < 0.8 * pitch
        if (
            previous is not None
            and previous_at == index - 1
            and only_name
            and close
            and _assign(cells[0], columns)[0] == "name"
            and len(previous.name) + len(cells[0].text) < MAX_NAME
        ):
            # a name continued on the next line, set closer than a new row would be
            previous.name = f"{previous.name} {cells[0].text}".strip()
            previous.evidence += "  " + cells[0].text
            previous_at = index
            continue
        if looked:
            reading.left_out += 1
    return reading
