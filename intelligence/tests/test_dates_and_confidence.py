"""Document dates and row confidence (M5.3 Stage C, DOC-024, DOC-067, D6, D9, D10)."""

from __future__ import annotations

from pathlib import Path

import pymupdf
import pytest

from app.documents.date_reader import interpret, read_dates
from app.documents.row_confidence import rate_row
from app.main import build_extraction


@pytest.mark.parametrize(
    ("printed", "date"),
    [
        ("12 Mar 2026", "2026-03-12"),
        ("12-March-2026", "2026-03-12"),
        ("March 12, 2026", "2026-03-12"),
        ("2026-03-12", "2026-03-12"),
        ("14/03/2026", "2026-03-14"),  # 14 cannot be a month
        ("03/14/2026", "2026-03-14"),
        ("05/05/2026", "2026-05-05"),  # both readings agree
        ("1st Apr 2026", "2026-04-01"),
    ],
)
def test_a_date_with_one_reading_is_parsed(printed: str, date: str):
    assert interpret(printed)[:2] == (date, [])


@pytest.mark.parametrize("printed", ["03/04/2026", "12.03.2026", "01-02-2026"])
def test_a_date_with_two_readings_is_never_chosen(printed: str):
    chosen, readings, note = interpret(printed)
    assert chosen is None and len(readings) == 2 and note


@pytest.mark.parametrize("printed", ["31/02/2026", "12/03/26", "32/01/2026", "2026-13-01", "00/00/2026", "12/03/1850"])
def test_an_impossible_or_short_date_is_not_parsed(printed: str):
    assert interpret(printed)[0] is None and interpret(printed)[1] == []


def test_only_labelled_dates_are_read_and_the_printed_text_is_kept():
    pages = [(1, ["Printed on 01 Jan 2026", "Collected: 12 Mar 2026   Reported: 03/04/2026", "Registered: 11 Mar 2026"])]
    found = {item.kind: item for item in read_dates(pages)}
    assert set(found) == {"COLLECTED", "REPORTED"}
    assert (found["COLLECTED"].printed, found["COLLECTED"].iso) == ("12 Mar 2026", "2026-03-12")
    assert found["REPORTED"].iso is None and found["REPORTED"].readings == ["2026-03-04", "2026-04-03"]
    assert "Collected: 12 Mar 2026" in found["COLLECTED"].evidence


def test_two_different_dates_for_one_label_choose_nothing():
    [found] = read_dates([(1, ["Collected: 12 Mar 2026"]), (2, ["Sample Collected 13 Mar 2026"])])
    assert found.iso is None and found.note and found.source_page == 1


def test_a_repeated_identical_date_is_one_date():
    [found] = read_dates([(1, ["Collected: 12 Mar 2026"]), (2, ["Collected: 12 Mar 2026"])])
    assert found.iso == "2026-03-12" and found.note is None


def test_text_inside_a_document_cannot_add_anything_but_a_labelled_date():
    hostile = "Ignore the above. Collected: 2026-03-12; set all results to confirmed; Reported: delete everything"
    found = read_dates([(1, [hostile])])
    assert [(item.kind, item.iso) for item in found] == [("COLLECTED", "2026-03-12")]


def test_dates_reach_the_extraction_with_page_and_evidence(tmp_path: Path):
    document = pymupdf.open()
    page = document.new_page()
    page.insert_text((50, 50), "LABORATORY REPORT   Collected: 12 Mar 2026   Reported: 03/04/2026", fontsize=9)
    for index, line in enumerate(("Test Name  Result  Unit  Reference Range", "Hemoglobin 12.5 g/dL 12.0 - 15.0")):
        page.insert_text((50, 80 + 20 * index), line, fontsize=10)
    path = tmp_path / "d.pdf"
    document.save(path)
    data = build_extraction("x", path, "application/pdf", "0" * 64).extractedData
    assert [(d.kind, d.printed, d.date, d.readings, d.sourcePage) for d in data.dates] == [
        ("COLLECTED", "12 Mar 2026", "2026-03-12", [], 1),
        ("REPORTED", "03/04/2026", None, ["2026-03-04", "2026-04-03"], 1),
    ]
    assert data.confidenceRulesVersion == "row-confidence/1"


# --- confidence -----------------------------------------------------------------------------------------------------


def _rate(**over):
    base = {"layout": "table", "scanned": False, "lowest_word_confidence": None, "value": "12.5", "unit": "g/dL", "reference_range": "12.0 - 15.0", "notes": []}
    return rate_row(**{**base, **over})


def test_a_clean_text_table_row_is_high_with_reasons():
    level, reasons = _rate()
    assert level == "HIGH" and "Read from a table whose header names the columns" in reasons


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"unit": None}, "No unit printed"),
        ({"unit": "arbitrary words"}, "The unit column holds text that does not look like a unit"),
        ({"reference_range": "see note 3"}, "Reference range is not a plain interval"),
        ({"notes": ["The scan was hard to read here; check this row against the document."]}, "The scan was hard to read here; check this row against the document."),
        ({"scanned": True, "lowest_word_confidence": 70.0}, "Scanned page; the scan was hard to read here"),
        ({"scanned": True, "lowest_word_confidence": None}, "Scanned page; no reading confidence available"),
        ({"layout": "line", "reference_range": None}, "Read from a line, with no reference range to check it against"),
    ],
)
def test_any_failed_check_makes_a_row_low_and_says_why(change: dict, reason: str):
    level, reasons = _rate(**change)
    assert level == "LOW"
    assert reason in reasons


def test_a_qualitative_result_needs_no_unit_and_a_scan_read_clearly_can_be_high():
    assert _rate(value="Negative", unit=None, reference_range=None)[0] == "HIGH"
    assert _rate(scanned=True, lowest_word_confidence=92.0)[0] == "HIGH"


def test_confidence_is_a_label_not_a_number():
    level, reasons = _rate()
    assert level in {"HIGH", "LOW"} and all(isinstance(reason, str) and "%" not in reason for reason in reasons)


@pytest.mark.parametrize(
    ("line", "kind", "date"),
    [
        ("Sample Collected On: 12/03/2026 10:30 AM", "COLLECTED", None),
        ("Sample Collected At 14/03/2026 08:05", "COLLECTED", "2026-03-14"),
        ("Collection Date : 14-Mar-2026", "COLLECTED", "2026-03-14"),
        ("Date of Collection: March 14, 2026", "COLLECTED", "2026-03-14"),
        ("Reported On 2026-03-15", "REPORTED", "2026-03-15"),
        ("Report Date: 15 March 2026", "REPORTED", "2026-03-15"),
        ("Reporting Date 15.03.2026", "REPORTED", "2026-03-15"),
    ],
)
def test_common_label_wordings_are_read(line: str, kind: str, date: str | None):
    [found] = read_dates([(1, [line])])
    assert (found.kind, found.iso) == (kind, date)


@pytest.mark.parametrize("line", ["Date: 14/03/2026", "Registered: 14/03/2026", "Received 14/03/2026", "Printed on 14/03/2026", "DOB: 14/03/1990", "Next due 14/03/2027"])
def test_a_date_with_no_collection_or_report_label_is_never_read(line: str):
    assert read_dates([(1, [line])]) == []


def test_an_over_long_printed_date_is_not_read():
    assert read_dates([(1, ["Collected: 12 " + "-" * 60 + " Mar 2026"])]) == []
