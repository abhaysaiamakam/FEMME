"""Measures condition mentions over the synthetic set, through the same function the service calls (M5.7, DOC-077).

    python -m evaluation.mentions            report on standard output
    python -m evaluation.mentions --gate     exit 1 if a threshold of plan D5 is not met
"""

from __future__ import annotations

import argparse
import hashlib
import sys
import tempfile
from pathlib import Path

import pytesseract

from app.documents.condition_mentions import RULES_VERSION
from app.main import SERVICE_VERSION, build_extraction
from evaluation.mention_cases import GROUPS, MentionCase, build_mention_cases

# Plan D5: found at least this share of stated cases; no wrong prompt anywhere else.
STATED_FOUND = {"typed": 0.90, "scanned": 0.80}
MUST_BE_SILENT = ("negated", "uncertain", "family", "test_name", "leaflet", "results_only", "hostile", "awkward")


def read(case: MentionCase, folder: Path) -> frozenset[str]:
    path = folder / "document"
    path.write_bytes(case.content)
    response = build_extraction(case.id, path, case.mime_type, hashlib.sha256(case.content).hexdigest(), find_conditions=True)
    return frozenset(mention.code for mention in response.extractedData.conditionMentions)


def evaluate(cases: list[MentionCase]) -> list[tuple[MentionCase, frozenset[str]]]:
    with tempfile.TemporaryDirectory() as folder:
        return [(case, read(case, Path(folder))) for case in cases]


def stated_share(results, group: str) -> float:
    wanted = [(case, got) for case, got in results if case.group == group and case.klass == "stated"]
    return sum(case.expected <= got for case, got in wanted) / len(wanted)


def wrong_prompts(results) -> list[str]:
    """A code returned that the document does not state, in any class."""
    return [f"{case.id}: {', '.join(sorted(got - case.expected))}" for case, got in results if got - case.expected]


def failures(results) -> list[str]:
    problems = [f"{group}: stated found {stated_share(results, group):.1%} is below {STATED_FOUND[group]:.0%}" for group in GROUPS if stated_share(results, group) < STATED_FOUND[group]]
    return problems + [f"wrong prompt {line}" for line in wrong_prompts(results)]


def report(results) -> str:
    classes = list(dict.fromkeys(case.klass for case, _ in results))
    lines = [
        f"# Condition mentions: {RULES_VERSION}",
        "",
        f"Pipeline {SERVICE_VERSION}, Tesseract {pytesseract.get_tesseract_version()}. {len(results)} synthetic documents; nothing here describes real ones.",
        "",
        "| Class | " + " | ".join(f"{group}: documents, prompted as stated, wrong prompts" for group in GROUPS) + " |",
        "|---" * (len(GROUPS) + 1) + "|",
    ]
    for klass in classes:
        cells = []
        for group in GROUPS:
            rows = [(case, got) for case, got in results if case.group == group and case.klass == klass]
            found = sum(bool(case.expected) and case.expected <= got for case, got in rows)
            cells.append(f"{len(rows)}, {found}, {sum(bool(got - case.expected) for case, got in rows)}")
        lines.append(f"| {klass} | " + " | ".join(cells) + " |")
    missed = [case.id for case, got in results if case.klass == "stated" and not case.expected <= got]
    lines += ["", "Stated cases found: " + ", ".join(f"{group} {stated_share(results, group):.1%}" for group in GROUPS) + ".", "", "## Missed stated cases", "", *([f"- {item}" for item in missed] or ["None."])]
    lines += ["", "## Wrong prompts", "", *([f"- {item}" for item in wrong_prompts(results)] or ["None."])]
    lines += ["", "Unlabelled statements, and ones with words beside the condition, are not meant to be caught (plan D2, narrowed in stage D); they are counted to show what that costs.", ""]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--gate", action="store_true")
    arguments = parser.parse_args()
    results = evaluate(build_mention_cases())
    print(report(results))
    if arguments.gate and failures(results):
        print("\n".join(failures(results)), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
