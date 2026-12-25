"""Finds a condition a document states in words (M5.7, DOC-075, DOC-077).

Fixed rules, English only, versioned. A condition is returned only where a diagnosis label or heading
is followed by nothing but condition names and a few harmless words. Anything else on the line, known
to us or not, returns nothing: listing words to reject could not keep up with how documents are
written, and a missed question is better than a wrong one. A bare name, a test name, a leaflet, a
negated or uncertain statement and anything about a relative return nothing. Nothing is ever worked
out from results, symptoms or medicines. Text in a document cannot change what is returned beyond the
seven codes below.
"""

from __future__ import annotations

import re

from pydantic import BaseModel

RULES_VERSION = "condition-mentions/1"
MAX_LINES_PER_PAGE = 400
MAX_LINE = 500
MAX_SENTENCE = 240
# Lines after a heading that still belong to it.
LIST_LINES = 6

# The words come from the backend's condition-module vocabulary; a shared contract file checks both sides.
CONDITION_WORDS: dict[str, tuple[str, ...]] = {
    "PCOS": ("pcos", "pmos"),
    "ENDOMETRIOSIS": ("endometriosis",),
    "MIGRAINE": ("migraine", "migraines", "chronic migraine", "menstrual migraine", "migraine with aura", "migraine without aura"),
    # The bare word "thyroid" is deliberately not used: it names an organ and many tests.
    "THYROID_CONDITION": ("thyroid condition", "hypothyroidism", "hyperthyroidism"),
    "PMDD": ("pmdd",),
    "ADENOMYOSIS": ("adenomyosis",),
    "PERIMENOPAUSE_MENOPAUSE": ("perimenopause or menopause", "perimenopause", "menopause"),
}

_PATTERNS = {
    code: re.compile(r"(?<![a-z0-9-])(?:" + "|".join(re.escape(word) for word in sorted(words, key=len, reverse=True)) + r")(?![a-z0-9-])")
    for code, words in CONDITION_WORDS.items()
}

_HEADINGS = r"(?:final |primary |secondary )?(?:diagnosis|diagnoses)|impression|assessment|(?:past )?medical history|past history|known case of"
_BULLET = r"^(?:[-*•·]|\d{1,2}[.)])?\s*"
_LABEL = re.compile(
    _BULLET + r"(?:(?:" + _HEADINGS + r")\s*[:\-–]|(?:(?:(?:the )?patient|she) is a )?(?:history of|h/o|k/c/o|known case of)\b)\s*[:\-–]?"
)
_HEADING_ONLY = re.compile(_BULLET + r"(?:" + _HEADINGS + r")\s*:?$")
_OTHER_HEADING = re.compile(r"^[a-z][a-z /&']{2,40}:")
# A heading about relatives silences the lines after it (a PDF rarely keeps the blank line that ends a section).
_FAMILY_HEADING = re.compile(r"\b(?:family (?:history|hx)|fhx|f/h|(?:mother|father|sister)'?s history)\b")
FAMILY_LINES = 4

# What may stand beside a condition's name without changing what is said.
_HARMLESS = re.compile(
    r"\b(?:and|known|chronic|episodic|with aura|without aura|since (?:\d{4}|\d{1,2} (?:years?|months?))|for \d{1,2} (?:years?|months?)|"
    r"diagnosed (?:in )?\d{4}|(?:on|under) (?:regular )?(?:treatment|medication|follow[- ]?up))\b|\(\d{4}\)|[,;+&/.]"
)
# A form that puts its answer on the next line.
_BARE_NO = re.compile(r"^[\s:\-–]*(?:no|nil|none|n|negative|absent)\b\.?$")

_NEGATED = re.compile(
    r"\b(?:no|not|nil|none|without|denies|denied|negative|absence|absent|unlikely|excluded|exclude|free of|ruled out|never)\b"
)
_UNCERTAIN = re.compile(
    r"\?|\b(?:suspected|suspicion|suspicious|possible|possibly|probable|probably|likely|rule out|r/o|evaluat\w*|screen\w*|"
    r"differential|provisional|query|consider|suggest\w*|may|might|could|versus|vs|if|risk|advised|test|tests|profile|panel|"
    r"workup|work-up|investigat\w*|await\w*|pending|unclear|unconfirmed|borderline|features of|before|pre)\b"
)
_RELATIVE = re.compile(
    r"\b(?:mother|father|sister|brother|aunt|uncle|grandmother|grandfather|daughter|son|maternal|paternal|family|sibling|relative|"
    r"husband|partner|cousin|parent|parents)\b"
)


class ConditionMention(BaseModel):
    code: str
    sentence: str
    sourcePage: int


def _clean(line: str) -> str:
    return re.sub(r"\s+", " ", line).strip()


def _stated(statement: str) -> list[str]:
    """The conditions a statement names, only when it says nothing else (when in doubt, nothing)."""
    rest = statement
    codes = []

    for code, pattern in _PATTERNS.items():
        rest, count = pattern.subn(" ", rest)

        if count:
            codes.append(code)

    return codes if not _HARMLESS.sub(" ", rest).strip() else []


def find_condition_mentions(pages: list[tuple[int, list[str]]]) -> list[ConditionMention]:
    """At most one mention per condition, and none for a condition the document anywhere denies."""
    found: dict[str, ConditionMention] = {}
    denied: set[str] = set()

    for number, raw_lines in pages:
        lines = [_clean(raw) for raw in raw_lines[:MAX_LINES_PER_PAGE]]
        under_heading = 0
        about_family = 0

        for index, line in enumerate(lines):
            if not line or len(line) > MAX_LINE:
                under_heading = about_family = 0
                continue

            low = line.lower()
            codes = [code for code, pattern in _PATTERNS.items() if pattern.search(low)]
            # a heading about a relative, named or not as "family history"
            family = bool(_FAMILY_HEADING.search(low)) or (low.endswith(":") and bool(_RELATIVE.search(low)))
            about_family = FAMILY_LINES + 1 if family else max(about_family - 1, 0)
            label = _LABEL.match(low)
            heading = bool(_HEADING_ONLY.match(low))
            listed = under_heading > 0 and not _OTHER_HEADING.match(low)

            if heading:
                under_heading = LIST_LINES
            elif listed and not family:
                under_heading -= 1
            else:
                under_heading = 0

            if not codes:
                continue

            following = lines[index + 1].lower() if index + 1 < len(lines) else ""

            # what the next line takes back: a bare "no", or a bracket that denies or doubts
            withdrawn = following.startswith("(") and bool(_NEGATED.search(following) or _UNCERTAIN.search(following))

            if _NEGATED.search(low) or _BARE_NO.match(following) or withdrawn:
                denied.update(codes)
                continue

            if about_family or _UNCERTAIN.search(low) or _RELATIVE.search(low):
                continue

            if label:
                statement = low[label.end():]
            elif listed:
                statement = re.sub(_BULLET, "", low)
            else:
                continue

            for code in _stated(statement):
                found.setdefault(code, ConditionMention(code=code, sentence=line[:MAX_SENTENCE], sourcePage=number))

    return [mention for code, mention in found.items() if code not in denied]
