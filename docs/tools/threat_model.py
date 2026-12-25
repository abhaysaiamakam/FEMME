#!/usr/bin/env python3
"""Keeps the FEMME threat model current (M6.1 plan D8, SEC-030).

    python3 docs/tools/threat_model.py --check

Fails (exit 1) when:
  * a threat names a test file that does not exist;
  * an API route (docs/api/*.json) is not placed in a component of the model;
  * a route that needs no sign-in sits anywhere but authentication, the probes or staff sign-in;
  * a threat marked Tested names no test, or an Open threat names no risk, finding or debt item;
  * a threat id is repeated, or a risk, finding or debt item it names does not exist.

Standard library only, so it runs in the docs job without installing anything.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODEL = "docs/security/THREAT-MODEL.md"
STATUSES = ("Tested", "Partial", "Open", "Gap", "Later")
# Routes that need no sign-in may belong only to these components, or sit under /staff/auth/ (staff sign-in).
PUBLIC_COMPONENTS = {"C2", "C4"}


def test_path(root: Path, kind: str, name: str) -> Path:
    return {
        "e2e": root / "backend" / "test" / f"{name}.e2e-spec.ts",
        "unit": root / "backend" / "src" / name,
        "py": root / "intelligence" / "tests" / f"{name}.py",
    }[kind]


def components(text: str) -> dict[str, list[str]]:
    """Component id -> route entries, from the component table."""
    found: dict[str, list[str]] = {}
    for line in text.splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) >= 4 and re.fullmatch(r"C\d+", cells[0]):
            found[cells[0]] = re.findall(r"`(/[^`]*)`", cells[-1])
    return found


def place(path: str, table: dict[str, list[str]]) -> tuple[str | None, bool]:
    """The component a path belongs to (most specific entry wins) and whether that is ambiguous."""
    best: list[tuple[int, str]] = []
    for comp, entries in table.items():
        for entry in entries:
            if entry.endswith("/*"):
                base = entry[:-2] or "/"
                if path == base or path.startswith(base.rstrip("/") + "/"):
                    best.append((len(base), comp))
            elif path == entry:
                best.append((10_000, comp))
    if not best:
        return None, False
    top = max(score for score, _ in best)
    winners = {comp for score, comp in best if score == top}
    return sorted(winners)[0], len(winners) > 1


def check(root: Path = ROOT) -> list[str]:
    problems: list[str] = []
    model = root / MODEL
    if not model.exists():
        return [f"{MODEL} is missing"]
    text = model.read_text()

    # Threat rows: | T01 | ... | evidence | status |
    seen: set[str] = set()
    risks = set(re.findall(r"^\| (R-\d+) ", (root / "docs/engineering/RISKS-AND-DEBT.md").read_text(), re.M)) if (root / "docs/engineering/RISKS-AND-DEBT.md").exists() else None
    debts = set(re.findall(r"^\| (TD-\d+) ", (root / "docs/engineering/RISKS-AND-DEBT.md").read_text(), re.M)) if risks is not None else None
    findings_file = root / "docs/security/FINDINGS.md"
    findings = set(re.findall(r"^\| (F-\d+) ", findings_file.read_text(), re.M)) if findings_file.exists() else None

    for line in text.splitlines():
        m = re.match(r"^\| ((?:T|P)\d+) \|", line)
        if not m:
            continue
        tid = m.group(1)
        if tid in seen:
            problems.append(f"{tid}: id used twice")
        seen.add(tid)
        cells = [c.strip() for c in line.strip().strip("|").split(" | ")]
        status = cells[-1].lstrip("*").strip()
        evidence_cell = cells[-2] if len(cells) >= 2 else ""
        refs = re.findall(r"\b(e2e|unit|py) ((?:`[^`]+`(?:, )?)+)", line)
        named = [(kind, n) for kind, body in refs for n in re.findall(r"`([^`]+)`", body)]
        for kind, name in named:
            if not test_path(root, kind, name).exists():
                problems.append(f"{tid}: {kind} `{name}` does not exist")
        keyword = next((s for s in STATUSES if status.startswith(s)), None)
        if keyword is None:
            problems.append(f"{tid}: status must begin with one of {', '.join(STATUSES)} (got {status[:30]!r})")
            continue
        has_evidence = bool(named) or "CI `" in evidence_cell
        if keyword == "Tested" and not has_evidence:
            problems.append(f"{tid}: marked Tested but names no test")
        if keyword == "Open" and not re.search(r"\b(R-\d+|F-\d+|TD-\d+)\b", status):
            problems.append(f"{tid}: marked Open but names no risk, finding or debt item")
        for ref in re.findall(r"\b(R-\d+|F-\d+|TD-\d+)\b", line):
            pool = risks if ref.startswith("R-") else findings if ref.startswith("F-") else debts
            if pool is not None and ref not in pool:
                problems.append(f"{tid}: {ref} does not exist")

    # Routes
    table = components(text)
    for needed in ("C1", "C2", "C3", "C4"):
        if not table.get(needed):
            problems.append(f"component {needed} lists no routes")
    api = root / "docs" / "api"
    for doc in sorted(api.glob("openapi*.json")) if api.exists() else []:
        for path, item in json.loads(doc.read_text()).get("paths", {}).items():
            comp, ambiguous = place(path, table)
            if comp is None:
                problems.append(f"route {path} ({doc.name}) is not in any component of the threat model")
                continue
            if ambiguous:
                problems.append(f"route {path} fits two components equally")
            for method, operation in item.items():
                security = operation.get("security")
                if security == [] and comp not in PUBLIC_COMPONENTS and not path.startswith("/staff/auth/"):
                    problems.append(f"{method.upper()} {path} needs no sign-in but sits in {comp}")
                if security and comp == "C4":
                    problems.append(f"{method.upper()} {path} needs sign-in but sits among the probes (C4)")
    return problems


def main(argv: list[str]) -> int:
    if argv[1:] != ["--check"]:
        print("usage: threat_model.py --check", file=sys.stderr)
        return 2
    problems = check()
    for problem in problems:
        print(problem)
    print(f"threat model: {len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
