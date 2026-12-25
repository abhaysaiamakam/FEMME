"""Position-based reading of laboratory rows (M5.3 Stage B, DOC-025..027, R-52, R-53)."""

from __future__ import annotations

from pathlib import Path

import pymupdf
import pytest

from app.documents.table_reader import Word, far_outside_range, is_unit, read_table
from app.main import build_extraction, parse_laboratory_observations, parse_page_results

LINE = 20.0


def _row(y: float, cells: list[tuple[float, str]], conf: float | None = None) -> list[Word]:
    return [Word(x, y, x + 6 * len(text), y + 10, word, conf=conf) for x, text in cells for word in [text]]


def _page(rows: list[list[Word]]) -> dict:
    return {
        "pageNumber": 1,
        "text": "",
        "method": "embedded_text",
        "ocrConfidence": None,
        "words": [word for row in rows for word in row],
    }


HEADER = _row(50, [(50, "Test"), (250, "Result"), (330, "Unit"), (420, "Reference")])
REORDERED_HEADER = _row(50, [(50, "Test"), (230, "Reference"), (370, "Unit"), (460, "Result")])


# --- R-52: a reference limit must never be reported as her result -------------------------------------------------


def test_value_comes_from_the_result_column_when_the_range_comes_first():
    rows = [
        REORDERED_HEADER,
        _row(70, [(50, "Hemoglobin"), (230, "12.0 - 15.0"), (370, "g/dL"), (460, "9.8")]),
        _row(90, [(50, "Uric Acid"), (230, "2.6 - 6.0"), (370, "mg/dL"), (460, "7.1")]),
    ]
    found = parse_laboratory_observations([_page(rows)])
    assert [(r.testName, r.originalValue, r.unit, r.referenceRange) for r in found] == [
        ("Hemoglobin", "9.8", "g/dL", "12.0 - 15.0"),
        ("Uric Acid", "7.1", "mg/dL", "2.6 - 6.0"),
    ]
    assert all(r.layout == "table" for r in found)


def test_a_line_where_the_first_number_starts_a_range_is_left_out_and_reported():
    page = {"pageNumber": 1, "text": "Hemoglobin 12.0 - 15.0 g/dL 9.8\nTSH 4.2 uIU/mL 0.4 - 4.0", "method": "embedded_text", "ocrConfidence": None}
    found, warnings = parse_page_results([page])
    assert [(r.testName, r.originalValue) for r in found] == [("TSH", "4.2")]
    assert warnings == ["Page 1: 1 line(s) looked like results but could not be read with certainty and were left out"]


def test_the_old_confusion_is_gone_end_to_end_on_a_real_pdf(tmp_path: Path):
    document = pymupdf.open()
    page = document.new_page()
    for title, x in (("Test", 50), ("Reference Range", 220), ("Unit", 360), ("Result", 450)):
        page.insert_text((x, 60), title, fontsize=10)
    for index, (name, interval, unit, value) in enumerate((("Hemoglobin", "12.0 - 15.0", "g/dL", "9.8"), ("MCH", "27 - 32", "pg", "32.3"))):
        for text, x in ((name, 50), (interval, 220), (unit, 360), (value, 450)):
            page.insert_text((x, 80 + 20 * index), text, fontsize=10)
    path = tmp_path / "r.pdf"
    document.save(path)
    result = build_extraction("x", path, "application/pdf", "0" * 64).extractedData.laboratoryResults
    assert [(r.testName, r.originalValue, r.unit, r.referenceRange) for r in result] == [
        ("Hemoglobin", "9.8", "g/dL", "12.0 - 15.0"),
        ("MCH", "32.3", "pg", "27 - 32"),
    ]


# --- rows and columns ---------------------------------------------------------------------------------------------


def test_a_qualitative_result_is_read_as_printed_and_footer_text_is_not_a_result():
    rows = [
        HEADER,
        _row(70, [(50, "Urine Protein"), (250, "Negative")]),
        _row(90, [(50, "HBsAg"), (250, "Non Reactive")]),
        _row(780, [(50, "Page 1 of 1"), (250, "This is a computer generated report.")]),
    ]
    found = parse_laboratory_observations([_page(rows)])
    assert [(r.testName, r.originalValue, r.unit) for r in found] == [("Urine Protein", "Negative", None), ("HBsAg", "Non Reactive", None)]


def test_a_name_with_no_result_is_not_invented_and_nothing_is_filled_in():
    rows = [HEADER, _row(70, [(50, "Hemoglobin"), (330, "g/dL"), (420, "12.0 - 15.0")]), _row(90, [(50, "TSH"), (250, "4.2"), (330, "uIU/mL")])]
    found = parse_laboratory_observations([_page(rows)])
    assert [(r.testName, r.originalValue) for r in found] == [("TSH", "4.2")]


def test_a_value_between_two_columns_is_left_out_and_counted_not_guessed():
    rows = [HEADER, _row(70, [(50, "Hemoglobin"), (292, "9.8"), (330, "g/dL")])]
    found, warnings = parse_page_results([_page(rows)])
    assert found == [] and len(warnings) == 1


def test_a_wrapped_name_is_joined_but_a_new_row_is_not():
    rows = [
        HEADER,
        _row(70, [(50, "Anti Thyroid Peroxidase"), (250, "12.0"), (330, "IU/mL"), (420, "0 - 34")]),
        _row(82, [(50, "Antibody Level")]),
        _row(102, [(50, "Ferritin"), (250, "40"), (330, "ng/mL"), (420, "13 - 150")]),
    ]
    found = parse_laboratory_observations([_page(rows)])
    assert [r.testName for r in found] == ["Anti Thyroid Peroxidase Antibody Level", "Ferritin"]


def test_a_page_without_a_header_falls_back_to_lines_and_says_so():
    rows = [_row(70, [(50, "TSH"), (60, "4.2")])]
    page = {"pageNumber": 1, "text": "TSH 4.2 uIU/mL 0.4 - 4.0", "method": "embedded_text", "ocrConfidence": None}
    assert [r.layout for r in parse_laboratory_observations([page])] == ["line"]
    assert read_table([word for row in rows for word in row]).has_header is False


# --- printed text is evidence -------------------------------------------------------------------------------------


def test_printed_value_unit_and_range_are_kept_exactly_and_nothing_is_converted():
    rows = [HEADER, _row(70, [(50, "Platelet Count"), (250, "1.52"), (330, "lakh/cumm"), (420, "1.5 - 4.5")])]
    [row] = parse_laboratory_observations([_page(rows)])
    assert (row.originalValue, row.unit, row.referenceRange) == ("1.52", "lakh/cumm", "1.5 - 4.5")
    assert row.evidence == "Platelet Count  1.52  lakh/cumm  1.5 - 4.5"


def test_an_unfamiliar_unit_or_range_text_is_kept_as_printed_with_a_note():
    rows = [HEADER, _row(70, [(50, "Thing"), (250, "4.1"), (330, "arbitrary words"), (480, "see note 3")])]
    [row] = parse_laboratory_observations([_page(rows)])
    assert (row.unit, row.referenceRange) == ("arbitrary words", "see note 3")
    assert len(row.readingNotes or []) == 2


@pytest.mark.parametrize("text", ["g/dL", "uIU/mL", "million/uL", "lakh/cumm", "%", "fL", "pg", "10^3/uL", "cells/uL"])
def test_unit_shapes_that_are_units(text: str):
    assert is_unit(text)


@pytest.mark.parametrize("text", ["H", "L", "HIGH", "12.0", "Negative", "Years", "", "(see note)"])
def test_texts_that_are_not_units(text: str):
    assert not is_unit(text)


# --- scans: never trusted quietly ---------------------------------------------------------------------------------


def test_a_word_the_ocr_engine_is_unsure_of_marks_the_row():
    rows = [HEADER, _row(70, [(50, "TSH"), (250, "4.2"), (330, "uIU/mL")], conf=35.0), _row(90, [(50, "FSH"), (250, "5.1"), (330, "mIU/mL")], conf=95.0)]
    found = parse_laboratory_observations([_page(rows)])
    assert [bool(r.readingNotes) for r in found] == [True, False]


def test_a_scanned_result_far_outside_its_range_is_marked_and_a_typed_one_is_not():
    assert far_outside_range("48", "0.4 - 4.0") and far_outside_range("0.1", "4 - 40")
    assert not far_outside_range("9.8", "12.0 - 15.0") and not far_outside_range("5", None) and not far_outside_range("5", "<5")
    rows = [HEADER, _row(70, [(50, "TSH"), (250, "48"), (330, "uIU/mL"), (420, "0.4 - 4.0")])]
    typed = _page(rows)
    scanned = {**typed, "method": "ocr", "ocrConfidence": 0.9}
    assert parse_laboratory_observations([typed])[0].readingNotes is None
    assert parse_laboratory_observations([scanned])[0].readingNotes


# --- R-53: a repaired (truncated) PDF is reported ----------------------------------------------------------------


def test_a_truncated_pdf_carries_a_warning(tmp_path: Path):
    document = pymupdf.open()
    for number in range(6):
        document.new_page().insert_text((50, 60), f"Hemoglobin 12.{number} g/dL 12.0 - 15.0", fontsize=10)
    whole = document.tobytes()
    cut = tmp_path / "cut.pdf"
    cut.write_bytes(whole[: len(whole) * 2 // 3])
    complete = tmp_path / "whole.pdf"
    complete.write_bytes(whole)
    damaged = build_extraction("x", cut, "application/pdf", "0" * 64).extractedData
    intact = build_extraction("x", complete, "application/pdf", "0" * 64).extractedData
    assert any("had to be repaired" in warning for warning in damaged.warnings)
    assert not any("repaired" in warning for warning in intact.warnings)


# --- sharper edges found by mutation checks -----------------------------------------------------------------------


def test_a_name_only_line_at_the_normal_row_spacing_is_a_row_not_a_continuation():
    rows = [HEADER, _row(70, [(50, "TSH"), (250, "4.2"), (330, "uIU/mL")]), _row(90, [(50, "Specimen serum")]), _row(110, [(50, "FSH"), (250, "5.1"), (330, "mIU/mL")])]
    found = parse_laboratory_observations([_page(rows)])
    assert [r.testName for r in found] == ["TSH", "FSH"]


def test_a_row_with_a_result_but_no_name_is_left_out_and_counted():
    rows = [HEADER, _row(70, [(250, "4.2"), (330, "uIU/mL")])]
    found, warnings = parse_page_results([_page(rows)])
    assert found == [] and len(warnings) == 1


def test_a_header_without_a_name_column_is_not_a_results_header():
    rows = [_row(50, [(250, "Result"), (330, "Unit")]), _row(70, [(250, "4.2"), (330, "uIU/mL")])]
    assert read_table([word for row in rows for word in row]).has_header is False


def test_a_scanned_line_result_far_outside_its_range_is_noted_like_a_table_row():
    page = {"pageNumber": 1, "text": "TSH 48 uIU/mL 0.4 - 4.0", "method": "ocr", "ocrConfidence": 0.9}
    [row] = parse_laboratory_observations([page])
    assert row.readingNotes and "far outside" in row.readingNotes[0]
