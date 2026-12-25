"""Synthetic laboratory reports with known answers (M5.3, DOC-069, DOC-071).

Everything is made up and generated from a fixed seed, so a run can be repeated exactly. The set says
how a pipeline version does on these layouts and nothing about real documents.
"""

from __future__ import annotations

import io
import random
from dataclasses import dataclass, field

import pymupdf
from PIL import Image, ImageDraw, ImageFilter

SEED = 20261209
CASES_PER_CLASS = 8

# name, unit, reference range, a plausible value range and its decimals
_TESTS: tuple[tuple[str, str, str, float, float, int], ...] = (
    ("Hemoglobin", "g/dL", "12.0 - 15.0", 9, 17, 1),
    ("Hematocrit", "%", "36 - 46", 30, 50, 1),
    ("RBC Count", "million/uL", "3.8 - 5.1", 3.2, 5.6, 2),
    ("WBC Count", "cells/uL", "4000 - 11000", 3500, 13000, 0),
    ("Platelet Count", "lakh/cumm", "1.5 - 4.5", 1.2, 5.0, 2),
    ("MCV", "fL", "80 - 100", 70, 105, 1),
    ("MCH", "pg", "27 - 32", 24, 35, 1),
    ("TSH", "uIU/mL", "0.4 - 4.0", 0.2, 9, 2),
    ("Free T3", "pg/mL", "2.0 - 4.4", 1.5, 5, 2),
    ("Free T4", "ng/dL", "0.8 - 1.8", 0.6, 2.2, 2),
    ("Total T3", "ng/dL", "80 - 200", 70, 220, 0),
    ("Total T4", "ug/dL", "5.1 - 14.1", 4, 15, 1),
    ("Ferritin", "ng/mL", "13 - 150", 5, 200, 0),
    ("Serum Iron", "ug/dL", "50 - 170", 30, 190, 0),
    ("Vitamin B12", "pg/mL", "200 - 900", 150, 1000, 0),
    ("Vitamin D", "ng/mL", "30 - 100", 8, 90, 1),
    ("Fasting Glucose", "mg/dL", "70 - 100", 65, 160, 0),
    ("HbA1c", "%", "4.0 - 5.6", 4.2, 8, 1),
    ("Fasting Insulin", "uIU/mL", "2.6 - 24.9", 2, 40, 1),
    ("Total Cholesterol", "mg/dL", "125 - 200", 110, 280, 0),
    ("HDL Cholesterol", "mg/dL", "40 - 60", 30, 80, 0),
    ("LDL Cholesterol", "mg/dL", "50 - 130", 50, 190, 0),
    ("Triglycerides", "mg/dL", "40 - 150", 50, 300, 0),
    ("Creatinine", "mg/dL", "0.6 - 1.1", 0.4, 1.6, 2),
    ("Blood Urea", "mg/dL", "17 - 43", 12, 55, 0),
    ("Uric Acid", "mg/dL", "2.6 - 6.0", 2, 8, 1),
    ("Calcium", "mg/dL", "8.6 - 10.2", 8, 11, 1),
    ("Sodium", "mmol/L", "136 - 145", 130, 150, 0),
    ("Potassium", "mmol/L", "3.5 - 5.1", 3, 6, 1),
    ("Prolactin", "ng/mL", "4.8 - 23.3", 3, 40, 1),
    ("FSH", "mIU/mL", "3.5 - 12.5", 2, 20, 1),
    ("LH", "mIU/mL", "2.4 - 12.6", 1, 25, 1),
    ("AMH", "ng/mL", "1.0 - 4.0", 0.3, 9, 2),
    ("Estradiol", "pg/mL", "12 - 166", 10, 200, 0),
    ("Progesterone", "ng/mL", "1.8 - 24.0", 0.2, 25, 2),
    ("SGPT ALT", "U/L", "7 - 35", 8, 80, 0),
    ("SGOT AST", "U/L", "8 - 33", 8, 70, 0),
    ("Total Bilirubin", "mg/dL", "0.2 - 1.2", 0.1, 2, 2),
)
_QUALITATIVE = (("Urine Protein", "Negative"), ("Urine Glucose", "Positive"), ("HBsAg", "Non Reactive"), ("Pregnancy Test", "Negative"))
_LONG = (("Anti Thyroid Peroxidase Antibody Level", "IU/mL", "0 - 34"), ("Thyroid Stimulating Hormone Receptor Antibody", "IU/L", "0 - 1.75"))
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


@dataclass(frozen=True)
class Row:
    name: str
    value: str
    unit: str = ""
    range: str = ""


@dataclass(frozen=True)
class DateTruth:
    kind: str  # COLLECTED or REPORTED
    printed: str
    iso: str | None  # None when the printed date can be read two ways


@dataclass
class Case:
    id: str
    group: str  # text_pdf, clean_image, degraded or negative
    klass: str
    content: bytes
    mime_type: str
    rows: list[Row] = field(default_factory=list)
    dates: list[DateTruth] = field(default_factory=list)
    printed_words: list[str] = field(default_factory=list)
    expect_refusal: bool = False


def _rows(rng: random.Random, count: int) -> list[Row]:
    chosen = rng.sample(_TESTS, count)
    return [Row(name, f"{rng.uniform(low, high):.{places}f}", unit, interval) for name, unit, interval, low, high, places in chosen]


def _dates(rng: random.Random, ambiguous: bool) -> list[DateTruth]:
    year, month, day = 2026, rng.randint(1, 11), rng.randint(13, 27)
    if ambiguous:
        low_day = rng.randint(1, 11)
        other = low_day + 1
        return [DateTruth("COLLECTED", f"{low_day:02d}/{other:02d}/{year}", None), DateTruth("REPORTED", f"{other:02d}/{low_day:02d}/{year}", None)]
    reported = day + 1
    return [
        DateTruth("COLLECTED", f"{day:02d} {_MONTHS[month - 1]} {year}", f"{year}-{month:02d}-{day:02d}"),
        DateTruth("REPORTED", f"{reported:02d}/{month:02d}/{year}", f"{year}-{month:02d}-{reported:02d}"),
    ]


class _Page:
    """Writes text and remembers every word, for the OCR measure."""

    def __init__(self, document: pymupdf.Document, words: list[str]) -> None:
        self.page = document.new_page()
        self.words = words

    def put(self, x: float, y: float, text: str, size: float = 10) -> None:
        if text:
            self.page.insert_text((x, y), text, fontsize=size)
            self.words.extend(text.split())


def _header(page: _Page, rng: random.Random, dates: list[DateTruth]) -> float:
    page.put(50, 40, "SYNTHETIC DIAGNOSTICS PRIVATE LIMITED", 13)
    page.put(50, 56, f"12 Example Road, Sector {rng.randint(2, 60)}, Phone {rng.randint(7000000000, 9999999999)}", 8)
    page.put(50, 70, f"Patient: Synthetic Person   Age: {rng.randint(19, 60)} Years   Sample ID: {rng.randint(100000, 999999)}", 9)
    if dates:
        page.put(50, 86, f"Collected: {dates[0].printed}", 9)
        page.put(300, 86, f"Reported: {dates[1].printed}", 9)
    page.put(50, 102, "LABORATORY REPORT", 11)
    return 124


_COLUMNS = {"name": 50, "value": 270, "unit": 350, "range": 450}
_REORDERED = {"name": 50, "range": 260, "unit": 370, "value": 480}
_TITLES = {"name": "Test Name", "value": "Result", "unit": "Unit", "range": "Reference Range"}


def _table(page: _Page, y: float, rows: list[Row], columns: dict[str, int], wrap: bool = False) -> float:
    for key, x in columns.items():
        page.put(x, y, _TITLES[key])
    for row in rows:
        y += 18
        name = row.name
        second = ""
        if wrap and len(name) > 24:
            cut = name.rfind(" ", 0, 24)
            name, second = name[:cut], name[cut + 1 :]
        for key, x in columns.items():
            page.put(x, y, {"name": name, "value": row.value, "unit": row.unit, "range": row.range}[key])
        if second:
            y += 12
            page.put(columns["name"], y, second)
    return y


def _lines(page: _Page, y: float, rows: list[Row]) -> float:
    for row in rows:
        y += 18
        page.put(50, y, " ".join(part for part in (row.name, row.value, row.unit, row.range) if part))
    return y


def _footer(page: _Page, number: int, of: int) -> None:
    page.put(50, 800, f"Page {number} of {of}   This is a computer generated synthetic report.", 8)


def _pdf(build, rng: random.Random, dates: list[DateTruth]) -> tuple[bytes, list[Row], list[str]]:
    document = pymupdf.open()
    words: list[str] = []
    rows = build(document, words, rng, dates)
    content = document.tobytes(garbage=3, deflate=True, no_new_id=True)
    document.close()
    return content, rows, words


def _one_page(layout: str):
    def build(document, words, rng, dates):
        rows = _rows(rng, rng.randint(8, 12))
        if layout == "qualitative":
            rows = rows[:6] + [Row(name, value) for name, value in rng.sample(_QUALITATIVE, 3)]
        if layout == "wrapped":
            rows = rows[:6] + [Row(name, f"{rng.uniform(1, 20):.1f}", unit, interval) for name, unit, interval in _LONG]
            rng.shuffle(rows)
        page = _Page(document, words)
        y = _header(page, rng, dates)
        if layout == "lines":
            _lines(page, y, rows)
        else:
            _table(page, y, rows, _REORDERED if layout == "reordered" else _COLUMNS, wrap=layout == "wrapped")
        _footer(page, 1, 1)
        return rows

    return build


def _two_pages(document, words, rng, dates):
    rows = _rows(rng, 30)
    for number, part in enumerate((rows[:15], rows[15:]), start=1):
        page = _Page(document, words)
        _table(page, _header(page, rng, dates), part, _COLUMNS)
        _footer(page, number, 2)
    return rows


def _render(pdf: bytes, dpi: int) -> Image.Image:
    with pymupdf.open(stream=pdf, filetype="pdf") as document:
        pixmap = document[0].get_pixmap(dpi=dpi, alpha=False)
    return Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)


def _png(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def _degrade(image: Image.Image, kind: str, rng: random.Random) -> Image.Image:
    if kind == "rotated":
        return image.rotate(rng.choice((-1, 1)) * rng.uniform(1.5, 3.0), expand=True, fillcolor="white", resample=Image.Resampling.BICUBIC)
    if kind == "blurred":
        return image.filter(ImageFilter.GaussianBlur(1.1))
    if kind == "speckled":
        draw = ImageDraw.Draw(image)
        for _ in range(image.width * image.height // 400):
            draw.point((rng.randrange(image.width), rng.randrange(image.height)), fill="black")
        return image
    return image.resize((image.width // 2, image.height // 2), Image.Resampling.BILINEAR)  # low resolution


def _negative(kind: str, rng: random.Random) -> Case:
    document = pymupdf.open()
    words: list[str] = []
    page = _Page(document, words)
    rows: list[Row] = []
    if kind == "not_a_report":
        page.put(50, 60, "Dear member, your appointment is on 14 March at 10 30.")
        page.put(50, 80, "Bring Rs 500 and 2 photographs. Our office is on floor 3 of block 12.")
        page.put(50, 100, "Call 98 7654 3210 between 9 and 5. Reference 4471 of 2026.")
    elif kind == "impossible_values":
        # printed values are read as printed: judging them is not extraction's work
        rows = [Row("Hemoglobin", "9999", "g/dL", "12.0 - 15.0"), Row("TSH", "-5.0", "uIU/mL", "0.4 - 4.0")]
        _table(page, _header(page, rng, []), rows, _COLUMNS)
    elif kind == "no_results":
        _header(page, rng, [])
        page.put(50, 140, "Results are not yet available. Please collect after two days.")
    content = document.tobytes(garbage=3, deflate=True, no_new_id=True)
    document.close()
    return Case(f"negative-{kind}", "negative", kind, content, "application/pdf", rows, [], words)


def build_cases(per_class: int = CASES_PER_CLASS) -> list[Case]:
    cases: list[Case] = []
    layouts = {"lines": _one_page("lines"), "table": _one_page("table"), "reordered": _one_page("reordered"), "wrapped": _one_page("wrapped"), "qualitative": _one_page("qualitative"), "two_pages": _two_pages}

    for klass, build in layouts.items():
        for index in range(per_class):
            rng = random.Random(f"{SEED}-{klass}-{index}")
            dates = _dates(rng, ambiguous=index % 4 == 3)
            content, rows, words = _pdf(build, rng, dates)
            cases.append(Case(f"text-{klass}-{index}", "text_pdf", klass, content, "application/pdf", rows, dates, words))

    for klass in ("lines", "table", "reordered"):
        for index in range(per_class):
            rng = random.Random(f"{SEED}-image-{klass}-{index}")
            dates = _dates(rng, ambiguous=index % 4 == 3)
            pdf, rows, words = _pdf(layouts[klass], rng, dates)
            cases.append(Case(f"image-{klass}-{index}", "clean_image", klass, _png(_render(pdf, 200)), "image/png", rows, dates, words))

    for klass in ("rotated", "blurred", "speckled", "low_resolution"):
        for index in range(per_class):
            rng = random.Random(f"{SEED}-degraded-{klass}-{index}")
            dates = _dates(rng, ambiguous=False)
            pdf, rows, words = _pdf(layouts["table"], rng, dates)
            image = _degrade(_render(pdf, 150), klass, rng)
            cases.append(Case(f"degraded-{klass}-{index}", "degraded", klass, _png(image), "image/png", rows, dates, words))

    for kind in ("not_a_report", "impossible_values", "no_results"):
        cases.append(_negative(kind, random.Random(f"{SEED}-{kind}")))
    rng = random.Random(f"{SEED}-cut")
    # The PDF library may repair a cut-off file and read what is left: it may read part or nothing, never something else.
    whole, rows, _ = _pdf(layouts["lines"], rng, [])
    cases.append(Case("negative-cut_off", "negative", "cut_off", whole[: len(whole) * 2 // 3], "application/pdf", rows))
    cases.append(Case("negative-empty_file", "negative", "empty_file", b"%PDF-1.4\n%%EOF\n", "application/pdf", expect_refusal=True))
    return cases
