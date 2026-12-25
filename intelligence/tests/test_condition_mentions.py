import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.documents.condition_mentions import CONDITION_WORDS, find_condition_mentions
from app.main import app
from evaluation.mention_cases import build_mention_cases
from evaluation.mentions import evaluate, failures, report

CONTRACTS = Path(__file__).resolve().parents[2] / "contracts" / "intelligence"


def codes(*lines: str) -> list[str]:
    return [mention.code for mention in find_condition_mentions([(1, list(lines))])]


def test_a_labelled_statement_is_found_with_its_sentence_and_page():
    [mention] = find_condition_mentions([(1, ["Header"]), (2, ["  Diagnosis:   PCOS  "])])
    assert (mention.code, mention.sentence, mention.sourcePage) == ("PCOS", "Diagnosis: PCOS", 2)


def test_a_bare_name_a_test_name_and_an_organ_are_not_a_diagnosis():
    for line in ("PCOS", "PCOS Profile", "Thyroid profile", "Impression: thyroid gland normal", "Menopausal hormone report"):
        assert codes(line) == [], line


def test_a_denial_anywhere_silences_that_condition_only():
    assert codes("Diagnosis: PCOS", "Impression: no evidence of PCOS", "Known case of migraine") == ["MIGRAINE"]


def test_a_list_ends_at_a_blank_line_or_another_heading():
    assert codes("Diagnosis:", "1. Adenomyosis") == ["ADENOMYOSIS"]
    assert codes("Diagnosis:", "", "Adenomyosis") == []
    assert codes("Diagnosis:", "Advice: endometriosis leaflet given") == []


def test_only_the_condition_and_a_few_harmless_words_may_follow_a_label():
    assert codes("Known case of migraine with aura since 2019") == ["MIGRAINE"]
    assert codes("K/C/O PCOS and migraine on treatment") == ["PCOS", "MIGRAINE"]
    for line in ("Assessment: discussed menopause", "History of migraine (mom)", "Diagnosis: PCOS (N)", "Known case of PCOS and diabetes"):
        assert codes(line) == [], line


def test_what_the_next_line_takes_back_and_what_a_relative_heading_covers():
    assert codes("History of migraine", "No") == []
    assert codes("Impression: PCOS", "(not confirmed)") == []
    assert codes("Paternal side:", "History of hypothyroidism") == []
    assert codes("FHx:", "Diagnosis: migraine") == []


def test_one_mention_per_condition_and_bounded_input():
    assert codes("Diagnosis: PMDD", "History of PMDD") == ["PMDD"]
    assert codes("Diagnosis: PCOS " + "x" * 600) == []
    [mention] = find_condition_mentions([(1, ["Diagnosis: PCOS " + "and PCOS " * 40])])
    assert len(mention.sentence) == 240


def test_the_words_are_the_shared_ones():
    shared = json.loads((CONTRACTS / "condition-words.json").read_text())
    assert {code: list(words) for code, words in CONDITION_WORDS.items()} == shared


def test_nothing_is_looked_for_unless_asked(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", "test-token")
    case = next(item for item in build_mention_cases() if item.id == "typed-stated-0-PCOS")
    headers = {"Content-Type": case.mime_type, "X-Femme-Service-Token": "test-token"}
    client = TestClient(app)
    for extra in ({}, {"X-Femme-Find-Conditions": "true"}):
        data = client.post("/internal/v1/document-extractions/x", content=case.content, headers={**headers, **extra}).json()["extractedData"]
        assert data["conditionMentions"] == [] and data["conditionRulesVersion"] is None
    data = client.post("/internal/v1/document-extractions/x", content=case.content, headers={**headers, "X-Femme-Find-Conditions": "yes"}).json()["extractedData"]
    assert [item["code"] for item in data["conditionMentions"]] == ["PCOS"]


def test_the_release_thresholds_are_met_on_the_synthetic_set():
    assert failures(evaluate(build_mention_cases())) == []


def test_the_gate_fails_on_one_wrong_prompt_and_on_too_few_found():
    cases = build_mention_cases()
    silent = next(case for case in cases if case.klass == "negated")
    perfect = [(case, case.expected if case.klass == "stated" else frozenset()) for case in cases]
    assert failures(perfect) == []
    wrong = [(case, frozenset({"PCOS"}) if case is silent else got) for case, got in perfect]
    assert failures(wrong) == [f"wrong prompt {silent.id}: PCOS"]
    assert silent.id in report(wrong)
    nothing = [(case, frozenset()) for case, _ in perfect]
    assert [line.split(":")[0] for line in failures(nothing)] == ["typed", "scanned"]
