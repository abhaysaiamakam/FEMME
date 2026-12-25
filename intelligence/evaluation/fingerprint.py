"""Fingerprints of the evaluation set, so the regression evidence cannot change unnoticed (M5.3)."""

from __future__ import annotations

import hashlib
import json

from evaluation.cases import Case, build_cases


def truth_fingerprint(cases: list[Case]) -> str:
    """What the set says is printed: ids, answers and dates. Independent of the PDF library."""
    body = [
        [c.id, c.group, c.klass, c.mime_type, [[r.name, r.value, r.unit, r.range] for r in c.rows], [[d.kind, d.printed, d.iso] for d in c.dates], c.printed_words, c.expect_refusal]
        for c in cases
    ]
    return hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()


def content_fingerprint(cases: list[Case]) -> str:
    """The exact bytes of every document."""
    digest = hashlib.sha256()
    for case in cases:
        digest.update(case.id.encode())
        digest.update(hashlib.sha256(case.content).digest())
    return digest.hexdigest()


if __name__ == "__main__":
    everything = build_cases()
    print(f"documents {len(everything)}\ntruth {truth_fingerprint(everything)}\ncontent {content_fingerprint(everything)}")
