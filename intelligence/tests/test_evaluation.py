"""The evaluation set and its scoring (M5.3, DOC-069): what measures the pipeline must itself be right."""

from __future__ import annotations

import pymupdf

from evaluation.cases import Case, DateTruth, Row, build_cases
from evaluation.run import evaluate, main, report
from evaluation.score import THRESHOLDS, Reading, Tally, failures, measures, score


def _case(**over) -> Case:
    base = {
        "id": "c",
        "group": "text_pdf",
        "klass": "table",
        "content": b"",
        "mime_type": "application/pdf",
        "rows": [Row("TSH", "4.2", "uIU/mL", "0.4 - 4.0"), Row("Urine Protein", "Negative")],
        "dates": [DateTruth("COLLECTED", "12 Mar 2026", "2026-03-12"), DateTruth("REPORTED", "03/04/2026", None)],
        "printed_words": ["TSH", "4.2", "uIU/mL"],
    }
    return Case(**{**base, **over})


def test_a_perfect_reading_scores_full_marks():
    reading = Reading(
        rows=[Row("tsh ", "4.2", "uIU/mL", "0.4–4.0"), Row("Urine Protein", "Negative")],
        dates={"COLLECTED": "2026-03-12"},
        text="TSH 4.2 uIU/mL",
    )
    found = measures(score(_case(), reading))
    assert found == {
        "rows_found": 1.0,
        "wrong_values": 0.0,
        "wrong_unflagged": 0.0,
        "high_share": 0.0,
        "high_wrong": None,
        "invented_rows": 0.0,
        "units_right": 1.0,
        "ranges_right": 1.0,
        "dates_found": 1.0,
        "wrong_dates": 0.0,
        "words_read": 1.0,
    }
    assert failures("text_pdf", score(_case(), reading)) == []


def test_each_kind_of_mistake_is_counted():
    tally = score(
        _case(),
        Reading(
            rows=[Row("TSH", "42", "mIU/L", "0.4 - 4"), Row("Page", "1"), Row("TSH", "4.2")],
            dates={"COLLECTED": "2026-12-03", "REPORTED": "2026-04-03"},
            text="TSH",
        ),
    )
    assert (tally.rows_found, tally.wrong_values, tally.invented_rows, tally.units_right, tally.ranges_right) == (1, 1, 2, 0, 0)
    # a date that can be read two ways must not be claimed at all
    assert (tally.dates_found, tally.wrong_dates) == (0, 2)
    assert tally.words_read == 1


def test_reading_nothing_fails_the_minimums_and_cannot_pass_by_silence():
    tally = score(_case(), Reading())
    assert failures("text_pdf", tally) == ["rows_found", "units_right", "ranges_right", "dates_found"]


def test_one_wrong_value_in_a_hundred_fails_a_text_pdf_and_not_an_image():
    tally = Tally(rows_expected=100, rows_found=100, wrong_values=1, units_expected=100, units_right=100, ranges_expected=100, ranges_right=100, dates_expected=2, dates_found=2)
    assert failures("text_pdf", tally) == ["wrong_values"]
    assert failures("clean_image", tally) == []


def test_degraded_and_negative_groups_have_no_pass_mark():
    assert set(THRESHOLDS) == {"text_pdf", "clean_image"}
    assert failures("degraded", Tally()) == []


def test_the_set_is_the_same_every_time_and_covers_every_class():
    first, second = build_cases(2), build_cases(2)
    assert [case.content for case in first] == [case.content for case in second]
    assert [case.rows for case in first] == [case.rows for case in second]
    classes = {(case.group, case.klass) for case in first}
    assert {group for group, _ in classes} == {"text_pdf", "clean_image", "degraded", "negative"}
    assert {klass for group, klass in classes if group == "text_pdf"} == {"lines", "table", "reordered", "wrapped", "qualitative", "two_pages"}
    assert {klass for group, klass in classes if group == "degraded"} == {"rotated", "blurred", "speckled", "low_resolution"}
    assert any(date.iso is None for case in first + build_cases() for date in case.dates)


def test_printed_answers_are_really_on_the_page():
    for case in build_cases(1):
        if case.group != "text_pdf":
            continue
        with pymupdf.open(stream=case.content, filetype="pdf") as document:
            text = " ".join(page.get_text() for page in document).split()
        for row in case.rows:
            for part in (row.value, row.unit, row.range):
                assert all(word in text for word in part.split()), (case.id, row.name, part)
        for date in case.dates:
            assert all(word in text for word in date.printed.split()), (case.id, date.printed)


def test_the_runner_reports_and_the_gate_fails_below_the_thresholds(capsys):
    totals = evaluate([case for case in build_cases(1) if case.klass in ("lines", "cut_off", "table") and case.group != "degraded"])
    text = report(totals)
    assert "Made-up documents only" in text and "Thresholds" in text
    cut = totals[("negative", "cut_off")]
    assert (cut.invented_rows, cut.wrong_values) == (0, 0)
    # the gate agrees with the thresholds on whatever it measured
    from evaluation.run import grouped

    expected = 1 if any(failures(group, tally) for group, tally in grouped(evaluate(build_cases(1))).items()) else 0
    assert main(["--per-class", "1", "--gate"]) == expected
    assert "## Thresholds" in capsys.readouterr().out


def test_a_wrong_value_that_carries_a_note_is_not_counted_as_silent():
    wrong = Reading(rows=[Row("TSH", "42", "uIU/mL", "0.4 - 4.0")], flagged={"tsh"})
    silent = Reading(rows=[Row("TSH", "42", "uIU/mL", "0.4 - 4.0")])
    assert (score(_case(), wrong).wrong_values, score(_case(), wrong).wrong_unflagged) == (1, 0)
    assert score(_case(), silent).wrong_unflagged == 1
