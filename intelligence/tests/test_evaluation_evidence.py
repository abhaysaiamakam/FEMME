"""The Stage A evidence is frozen (M5.3, owner instruction 2026-12-09): the dataset, the 0.1.0 baseline and the D3 thresholds."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from evaluation.cases import build_cases
from evaluation.fingerprint import truth_fingerprint
from evaluation.score import THRESHOLDS

FOLDER = Path(__file__).resolve().parent.parent / "evaluation"
EVIDENCE = json.loads((FOLDER / "EVIDENCE.json").read_text())


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_the_dataset_has_not_changed():
    cases = build_cases()
    assert len(cases) == EVIDENCE["dataset"]["documents"]
    assert _sha(FOLDER / "cases.py") == EVIDENCE["dataset"]["casesPy"]
    assert truth_fingerprint(cases) == EVIDENCE["dataset"]["truthFingerprint"]


def test_the_baseline_report_has_not_changed():
    assert _sha(FOLDER / EVIDENCE["baseline"]["file"]) == EVIDENCE["baseline"]["sha256"]


def test_the_d3_thresholds_are_exactly_the_approved_ones():
    approved = {group: {name: tuple(rule) for name, rule in rules.items()} for group, rules in EVIDENCE["thresholdsD3"].items()}
    assert THRESHOLDS == approved
