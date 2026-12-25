"""Suggests what kind of document a text is (M5.2, DOC-005, ADR-076).

Fixed phrases, English only, versioned. No model and no learning: there is no evaluated data for one.
The answer is a suggestion for its owner to accept or dismiss, with a level and not a percentage,
because no accuracy has been measured. It can only ever name a type from this module: nothing in a
document can make it say anything else.
"""

from __future__ import annotations

import re
from typing import Literal

from pydantic import BaseModel

RULES_VERSION = "document-type-rules/1"
# Only the beginning of a long document is read.
MAX_CHARACTERS = 20_000
# A phrase here, in the first characters, reads as a heading.
HEADING_CHARACTERS = 300

SuggestedType = Literal[
    "LAB_REPORT",
    "PRESCRIPTION",
    "SCAN_REPORT",
    "DISCHARGE_SUMMARY",
    "MEDICAL_CERTIFICATE",
    "MEDICAL_HISTORY",
]
Level = Literal["STRONG", "WEAK"]


class TypeSuggestion(BaseModel):
    type: SuggestedType
    level: Level
    rulesVersion: str


# For each type: names it goes by, and words its contents tend to use.
_RULES: dict[SuggestedType, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "LAB_REPORT": (
        ("laboratory report", "lab report", "blood count", "thyroid profile", "department of biochemistry", "routine examination"),
        ("reference range", "reference interval", "specimen", "sample", "pathologist", "hemoglobin", "haemoglobin", "serum", "plasma"),
    ),
    "PRESCRIPTION": (
        ("prescription", "rx"),
        ("tab", "cap", "twice daily", "once daily", "at bedtime", "after food", "refills", "dispense", "sig", "1-0-1"),
    ),
    "SCAN_REPORT": (
        ("ultrasound", "sonography", "mri", "ct scan", "x-ray", "mammogram", "scan report"),
        ("impression", "findings", "radiologist", "transducer", "technique", "study", "bi-rads"),
    ),
    "DISCHARGE_SUMMARY": (
        ("discharge summary",),
        ("date of admission", "date of discharge", "course in hospital", "hospital course", "condition at discharge", "on discharge"),
    ),
    "MEDICAL_CERTIFICATE": (
        ("medical certificate", "certificate of medical fitness", "fitness certificate"),
        ("this is to certify", "hereby certify", "advised rest", "fit to resume", "registration number"),
    ),
    "MEDICAL_HISTORY": (
        ("medical history", "patient history"),
        ("past medical history", "family history", "surgical history", "social history", "chief complaint", "allergies"),
    ),
}
# A discharge summary or a history normally quotes results and medicines: its own name settles it.
_CONTAINING = ("DISCHARGE_SUMMARY",)


def _has(text: str, phrase: str) -> bool:
    # Whole words only. The phrases are literals, so no input can make matching expensive.
    return re.search(rf"(?<![a-z0-9_]){re.escape(phrase)}(?![a-z0-9_])", text) is not None


def suggest_type(text: str) -> TypeSuggestion | None:
    normalised = re.sub(r"\s+", " ", text[:MAX_CHARACTERS]).strip().lower()
    heading = normalised[:HEADING_CHARACTERS]
    scores: dict[SuggestedType, tuple[int, int]] = {}

    for kind, (names, words) in _RULES.items():
        named = any(_has(heading, name) for name in names)
        supported = sum(1 for word in words if _has(normalised, word))
        # (strength, how much supports it); strength 2 is STRONG, 1 is WEAK.
        if named and supported >= 1:
            scores[kind] = (2, supported)
        elif named or supported >= 2:
            scores[kind] = (1, supported)

    if not scores:
        return None

    for kind in _CONTAINING:
        if scores.get(kind, (0, 0))[0] == 2:
            return TypeSuggestion(type=kind, level="STRONG", rulesVersion=RULES_VERSION)

    best = max(scores.values())
    leaders = [kind for kind, score in scores.items() if score == best]
    # Two kinds equally likely: say nothing rather than pick one.
    if len(leaders) != 1:
        return None
    return TypeSuggestion(type=leaders[0], level="STRONG" if best[0] == 2 else "WEAK", rulesVersion=RULES_VERSION)
