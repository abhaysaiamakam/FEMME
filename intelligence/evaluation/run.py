"""Runs the extraction pipeline over the synthetic set and writes a report (M5.3, DOC-069).

    python -m evaluation.run            report on standard output
    python -m evaluation.run --gate     exit 1 if a threshold is not met

It calls the same function the service calls, so what is measured is what runs. Run it in the service's
own image for a result that stands for a release: OCR differs between Tesseract versions.
"""

from __future__ import annotations

import argparse
import hashlib
import sys
import tempfile
from pathlib import Path

import pymupdf
import pytesseract
from fastapi import HTTPException

from app.main import (
    SERVICE_VERSION,
    build_extraction,
    extract_image_page,
    extract_pdf_pages,
)
from evaluation.cases import CASES_PER_CLASS, SEED, Case, Row, build_cases
from evaluation.score import (
    THRESHOLDS,
    Reading,
    Tally,
    _name,
    failures,
    measures,
    score,
)


def read(case: Case, folder: Path) -> Reading:
    path = folder / "document"
    path.write_bytes(case.content)
    try:
        response = build_extraction(case.id, path, case.mime_type, hashlib.sha256(case.content).hexdigest())
        pages, _ = (extract_pdf_pages if case.mime_type == "application/pdf" else extract_image_page)(path)
    except HTTPException:
        return Reading(refused=True)
    data = response.extractedData
    rows = [Row(item.testName, item.originalValue, item.unit or "", item.referenceRange or "") for item in data.laboratoryResults]
    # a pipeline that reads no dates has no such field
    flagged = {_name(item.testName) for item in data.laboratoryResults if getattr(item, "readingNotes", None)}
    high = {_name(item.testName) for item in data.laboratoryResults if getattr(item, "confidence", None) == "HIGH"}
    dates = {item.kind: item.date for item in getattr(data, "dates", []) or [] if item.date}
    text = "\n".join(page["text"] for page in pages) if case.group != "text_pdf" else None
    return Reading(rows=rows, dates=dates, text=text, flagged=flagged, high=high)


def evaluate(cases: list[Case]) -> dict[tuple[str, str], Tally]:
    totals: dict[tuple[str, str], Tally] = {}
    with tempfile.TemporaryDirectory() as folder:
        for case in cases:
            totals.setdefault((case.group, case.klass), Tally()).add(score(case, read(case, Path(folder))))
    return totals


def grouped(totals: dict[tuple[str, str], Tally]) -> dict[str, Tally]:
    groups: dict[str, Tally] = {}
    for (group, _), tally in totals.items():
        groups.setdefault(group, Tally()).add(tally)
    return groups


def _percent(value: float | None) -> str:
    return "n/a" if value is None else f"{value * 100:.1f}%"


def report(totals: dict[tuple[str, str], Tally]) -> str:
    columns = ("rows_found", "wrong_values", "wrong_unflagged", "high_share", "high_wrong", "invented_rows", "units_right", "ranges_right", "dates_found", "wrong_dates", "words_read")
    heading = "| " + " | ".join(("Group", "Class", "Docs", "Rows", *[c.replace("_", " ") for c in columns])) + " |"
    lines = [
        "# Extraction evaluation",
        "",
        (
            f"Pipeline `{SERVICE_VERSION}`; synthetic set seed {SEED}, {CASES_PER_CLASS} documents per class; "
            f"PyMuPDF {pymupdf.VersionBind}; Tesseract {pytesseract.get_tesseract_version()}."
        ),
        "Made-up documents only: these figures say nothing about real reports.",
        "",
        heading,
        "|" + "---|" * (4 + len(columns)),
    ]

    def row(group: str, klass: str, tally: Tally) -> str:
        found = measures(tally)
        return "| " + " | ".join((group, klass, str(tally.documents), str(tally.rows_expected), *[_percent(found[c]) for c in columns])) + " |"

    for (group, klass), tally in sorted(totals.items()):
        if group != "negative":
            lines.append(row(group, klass, tally))
    groups = grouped(totals)
    for group in ("text_pdf", "clean_image", "degraded"):
        if group in groups:
            lines.append(row(f"**{group}**", "**all**", groups[group]))

    lines += ["", "## Incorrect and incomplete documents", "", "| Class | Expected rows | Found | Invented | Wrong values | Refused (expected) |", "|---|---|---|---|---|---|"]
    for (group, klass), tally in sorted(totals.items()):
        if group == "negative":
            lines.append(f"| {klass} | {tally.rows_expected} | {tally.rows_found} | {tally.invented_rows} | {tally.wrong_values} | {tally.refused} ({tally.refusals_expected}) |")

    lines += ["", "## Thresholds (D3; degraded images have none)", "", "| Group | Not met |", "|---|---|"]
    for group in THRESHOLDS:
        if group in groups:
            failed = failures(group, groups[group])
            lines.append(f"| {group} | {', '.join(failed) if failed else 'all met'} |")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--gate", action="store_true", help="exit 1 if a threshold is not met")
    parser.add_argument("--per-class", type=int, default=CASES_PER_CLASS)
    arguments = parser.parse_args(argv)
    totals = evaluate(build_cases(arguments.per_class))
    sys.stdout.write(report(totals))
    if arguments.gate and any(failures(group, tally) for group, tally in grouped(totals).items()):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
