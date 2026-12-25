#!/usr/bin/env python3
"""FEMME documentation traceability tool.

Single source of requirement data: the requirement tables in docs/product/*.md.
Every table row whose first cell is a requirement ID is parsed:

    | ID | Requirement | Source | Acceptance criteria | Depends | Milestone | Status |

From those rows this tool generates (never edit the outputs by hand):

    docs/engineering/TRACEABILITY.md   master requirements traceability matrix
    docs/product/SOURCE-REGISTER.md    every FEMME.md heading -> requirement IDs, and
                                       the reverse audit of uncovered source lines
    docs/roadmap/COVERAGE-REPORT.md    requirement -> phase/milestone coverage and
                                       consistency findings

and checks every relative Markdown link under docs/.

Derived requirements: when a requirement is split but kept as the original source
requirement, the parent's text says "Parent of X, Y" and lists X, Y in Depends, and
each child's text says "Derived from <parent>". --check fails if the two sides disagree.

Usage:  python3 docs/tools/trace.py          (writes outputs, prints summary)
        python3 docs/tools/trace.py --check  (exit 1 on any coverage/consistency failure)

Standard library only. Run from any directory.
"""
from __future__ import annotations

import hashlib
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs"
SOURCE = ROOT / "FEMME.md"
PRODUCT = DOCS / "product"
TRACKER = DOCS / "roadmap" / "MILESTONE-TRACKER.md"

ID_RE = re.compile(r"^(?:[A-Z]{2,4}-[A-Z]{3,4}-\d{3}|[A-Z]{2,4}-\d{3})$")
MS_RE = re.compile(r"\bM(\d{1,2})\.(\d{1,2})\b")
RANGE_RE = re.compile(r"L(\d+)(?:\s*[-–]\s*(\d+))?")
LINK_RE = re.compile(r"\[[^\]]*\]\(([^)\s]+)\)")
STATUSES = ["PL", "RD", "IP", "BL", "IM", "TS", "AC", "PV"]
STATUS_NAMES = {
    "PL": "Planned", "RD": "Ready", "IP": "In progress", "BL": "Blocked",
    "IM": "Implemented", "TS": "Tested", "AC": "Accepted", "PV": "Production validated",
}


def content_lines(text: str) -> dict[int, str]:
    """Meaningful FEMME.md lines: non-blank, not image links, not stray numbers."""
    out = {}
    for no, line in enumerate(text.splitlines(), start=1):
        s = line.strip()
        if not s or "images.openai.com" in s or re.fullmatch(r"\d+", s):
            continue
        out[no] = s
    return out


def headings(text: str) -> list[tuple[int, int, str]]:
    res = []
    for no, line in enumerate(text.splitlines(), start=1):
        m = re.match(r"^(#{1,6})\s+(.*)$", line)
        if m:
            res.append((no, len(m.group(1)), m.group(2).replace("**", "").strip()))
    return res


def split_row(line: str) -> list[str]:
    cells = [c.strip() for c in line.strip().strip("|").split("|")]
    return cells


def parse_requirements():
    reqs, problems = [], []
    for path in sorted(PRODUCT.glob("[0-9][0-9]-*.md")):
        for no, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if not line.startswith("|"):
                continue
            cells = split_row(line)
            if not cells or not ID_RE.match(cells[0]):
                continue
            if len(cells) != 7:
                problems.append(f"{path.name}:{no} {cells[0]} has {len(cells)} cells (expected 7)")
                continue
            rid, text, src, ac, deps, ms, status = cells
            ranges, eng = [], False
            for tok in re.split(r"[;,]", src):
                tok = tok.strip()
                if not tok:
                    continue
                if tok.startswith("ENG"):
                    eng = True
                    continue
                m = RANGE_RE.fullmatch(tok)
                if not m:
                    problems.append(f"{path.name}:{no} {rid} bad source token '{tok}'")
                    continue
                a = int(m.group(1)); b = int(m.group(2) or a)
                if b < a:
                    problems.append(f"{path.name}:{no} {rid} reversed range {tok}")
                ranges.append((a, b))
            code = status.split()[0].strip("*`").rstrip(",;") if status else ""
            if code not in STATUSES:
                problems.append(f"{path.name}:{no} {rid} unknown status '{status}'")
            mss = [f"M{a}.{b}" for a, b in MS_RE.findall(ms)]
            if not mss and "DEFER" not in ms:
                problems.append(f"{path.name}:{no} {rid} has no milestone or DEFER")
            reqs.append(dict(id=rid, text=text, src=src, ranges=ranges, eng=eng, ac=ac,
                             deps=deps, ms=ms, mss=mss, status=status, code=code,
                             file=path.name, line=no))
    return reqs, problems


def parse_milestones():
    defined = {}
    if TRACKER.exists():
        for line in TRACKER.read_text(encoding="utf-8").splitlines():
            if line.startswith("| M"):
                cells = split_row(line)
                if re.fullmatch(r"M\d{1,2}\.\d{1,2}", cells[0]):
                    defined[cells[0]] = cells[1] if len(cells) > 1 else ""
    return defined


def check_links() -> list[str]:
    bad = []
    for md in DOCS.rglob("*.md"):
        for no, line in enumerate(md.read_text(encoding="utf-8").splitlines(), 1):
            for target in LINK_RE.findall(line):
                if re.match(r"^[a-z]+:", target) or target.startswith("#"):
                    continue
                path = target.split("#")[0]
                if path and not (md.parent / path).resolve().exists():
                    bad.append(f"{md.relative_to(ROOT)}:{no} -> {target}")
    return bad


def section_spans(hs, last_line):
    spans = []
    for i, (no, lvl, title) in enumerate(hs):
        end = last_line
        for no2, lvl2, _ in hs[i + 1:]:
            if lvl2 <= lvl:
                end = no2 - 1
                break
        spans.append((no, end, lvl, title))
    return spans


def md_escape(s: str) -> str:
    return s.replace("|", "\\|")


def main() -> int:
    check_only = "--check" in sys.argv
    text = SOURCE.read_text(encoding="utf-8")
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]
    lines = content_lines(text)
    hs = headings(text)
    heading_lines = {h[0] for h in hs}
    last = len(text.splitlines())

    reqs, problems = parse_requirements()
    ids = [r["id"] for r in reqs]
    dupes = [i for i, c in Counter(ids).items() if c > 1]
    known = set(ids)
    milestones = parse_milestones()

    covered = defaultdict(list)
    for r in reqs:
        for a, b in r["ranges"]:
            for n in range(a, b + 1):
                if n in lines:
                    covered[n].append(r["id"])
                elif n > last:
                    problems.append(f"{r['id']} cites L{n} beyond end of FEMME.md")
    uncovered = [n for n in lines if n not in heading_lines and n not in covered]

    unknown_ms = sorted({(r["id"], m) for r in reqs for m in r["mss"] if milestones and m not in milestones})
    unknown_deps = []
    for r in reqs:
        for tok in re.findall(r"\b(?:[A-Z]{2,4}-[A-Z]{3,4}-\d{3}|[A-Z]{2,4}-\d{3})\b", r["deps"]):
            if tok.startswith(("DD-", "ADR-")):  # decision references, not requirements
                continue
            if tok not in known:
                unknown_deps.append((r["id"], tok))
    # Derived requirements: a parent kept as the original source requirement
    # names its children ("Parent of X, Y") and lists them in Depends; each
    # child says "Derived from <parent>". Both directions must agree.
    by_id = {r["id"]: r for r in reqs}
    id_pat = r"(?:[A-Z]{2,4}-[A-Z]{3,4}-\d{3}|[A-Z]{2,4}-\d{3})"
    for r in reqs:
        for parent in re.findall(rf"Derived from ({id_pat})", r["text"]):
            p = by_id.get(parent)
            if not p:
                problems.append(f"{r['id']} derived from unknown {parent}")
                continue
            if r["id"] not in re.findall(id_pat, p["deps"]):
                problems.append(f"{parent} does not list derived {r['id']} in Depends")
            if r["id"] not in re.findall(id_pat, " ".join(re.findall(r"Parent of [^.]*", p["text"]))):
                problems.append(f"{parent} does not name derived {r['id']} as 'Parent of'")
        for listing in re.findall(r"Parent of ([^.]*)", r["text"]):
            for child in re.findall(id_pat, listing):
                c = by_id.get(child)
                if not c or f"Derived from {r['id']}" not in c["text"]:
                    problems.append(f"{r['id']} names {child} as derived, but {child} does not say 'Derived from {r['id']}'")
    no_ac = [r["id"] for r in reqs if not r["ac"] or r["ac"] in {"-", "—"}]
    no_source = [r["id"] for r in reqs if not r["ranges"] and not r["eng"]]
    links = check_links()

    # ---------- TRACEABILITY.md ----------
    by_file = defaultdict(list)
    for r in reqs:
        by_file[r["file"]].append(r)
    status_counts = Counter(r["code"] for r in reqs)
    out = [
        "# FEMME Master Requirements Traceability Matrix",
        "",
        "> **Generated** by [`docs/tools/trace.py`](../tools/trace.py) from the requirement tables in "
        "[`docs/product/`](../product/README.md). Do not edit by hand: change the product spec and re-run the tool.",
        f"> Source: `FEMME.md` sha256 `{digest}…`. Requirement data, acceptance criteria and evidence live in the specs; "
        "this matrix is the cross-reference index.",
        "",
        "Related: [source coverage register](../product/SOURCE-REGISTER.md) · "
        "[roadmap coverage report](../roadmap/COVERAGE-REPORT.md) · "
        "[legacy matrix (2026-12-04 baseline)](TRACEABILITY-BASELINE-2026-12-04.md) · "
        "[status legend](../product/README.md#status-codes)",
        "",
        "## Summary",
        "",
        f"- Requirements: **{len(reqs)}** ({sum(1 for r in reqs if r['eng'] and not r['ranges'])} engineering-identified, "
        f"rest traced to FEMME.md line ranges)",
        f"- Meaningful FEMME.md content lines: **{len(lines) - len(heading_lines & set(lines))}** non-heading; "
        f"uncovered: **{len(uncovered)}**",
        "- Status: " + " · ".join(f"{STATUS_NAMES[s]} {status_counts.get(s, 0)}" for s in STATUSES),
        "",
    ]
    for fname in sorted(by_file):
        out += [f"## {fname}", "", "| ID | Requirement | FEMME.md | Depends | Milestone | Status |",
                "|---|---|---|---|---|---|"]
        for r in by_file[fname]:
            req = r["text"] if len(r["text"]) <= 140 else r["text"][:137] + "…"
            out.append(
                f"| [{r['id']}](../product/{fname}) | {md_escape(req)} | {md_escape(r['src'])} | "
                f"{md_escape(r['deps'])} | {md_escape(r['ms'])} | {md_escape(r['status'])} |")
        out.append("")
    out += ["## Legacy ID mapping (from the 2026-12-04 matrix)", "",
            "Legacy IDs are preserved for history; new work cites the new IDs. "
            "Mapping is maintained in [product/README.md](../product/README.md#legacy-id-mapping).", ""]
    (DOCS / "engineering" / "TRACEABILITY.md").write_text("\n".join(out) + "\n", encoding="utf-8")

    # ---------- SOURCE-REGISTER.md ----------
    spans = section_spans(hs, last)
    reg = [
        "# FEMME.md Source Coverage Register",
        "",
        "> **Generated** by [`docs/tools/trace.py`](../tools/trace.py). Lists every heading of `FEMME.md` "
        f"(sha256 `{digest}…`) with the requirement IDs whose cited line ranges fall inside that section, "
        "followed by the reverse audit of content lines not cited by any requirement.",
        "",
        f"- Headings: **{len(hs)}** · content lines (non-heading): **{len([n for n in lines if n not in heading_lines])}** · "
        f"uncovered: **{len(uncovered)}**",
        "",
        "| Line | Heading | Section span | Requirement IDs (direct) |",
        "|---|---|---|---|",
    ]
    for start, end, lvl, title in spans:
        child_starts = [s for s, e, l, t in spans if s > start and s <= end and l > lvl]
        direct_end = (min(child_starts) - 1) if child_starts else end
        ids_here = sorted({i for n in range(start, direct_end + 1) for i in covered.get(n, [])})
        content_here = [n for n in range(start + 1, direct_end + 1) if n in lines and n not in heading_lines]
        if not ids_here:
            cell = "— (no own content; see sub-sections)" if not content_here else "**UNCOVERED**"
        else:
            cell = ", ".join(ids_here)
        reg.append(f"| {start} | {'#' * lvl} {md_escape(title)} | L{start}–L{end} | {cell} |")
    reg += ["", "## Reverse audit — uncovered content lines", ""]
    if uncovered:
        reg += ["| Line | Text |", "|---|---|"] + [f"| {n} | {md_escape(lines[n][:160])} |" for n in uncovered]
    else:
        reg.append("None. Every meaningful non-heading line of FEMME.md is cited by at least one requirement.")
    (PRODUCT / "SOURCE-REGISTER.md").write_text("\n".join(reg) + "\n", encoding="utf-8")

    # ---------- COVERAGE-REPORT.md ----------
    phase_reqs = defaultdict(set)
    ms_reqs = defaultdict(set)
    for r in reqs:
        for m in r["mss"]:
            ms_reqs[m].add(r["id"])
            phase_reqs["P" + m[1:].split(".")[0]].add(r["id"])
    deferred = [r["id"] for r in reqs if "DEFER" in r["ms"]]
    unassigned = [r["id"] for r in reqs if not r["mss"] and "DEFER" not in r["ms"]]
    empty_ms = sorted((m for m in milestones if m not in ms_reqs), key=lambda m: tuple(map(int, m[1:].split("."))))
    cov = [
        "# Roadmap Coverage Report",
        "",
        "> **Generated** by [`docs/tools/trace.py`](../tools/trace.py). Demonstrates that every requirement is assigned "
        "to a milestone in [MILESTONE-TRACKER.md](MILESTONE-TRACKER.md) or to a justified deferral in "
        "[DEFERRED-DECISIONS.md](DEFERRED-DECISIONS.md).",
        "",
        "## Results",
        "",
        "| Check | Result |",
        "|---|---|",
        f"| Requirements parsed | {len(reqs)} |",
        f"| Requirements assigned to ≥1 milestone | {len(reqs) - len(unassigned) - len(deferred)} |",
        f"| Requirements explicitly deferred (DEFER) | {len(deferred)} |",
        f"| Requirements without assignment | **{len(unassigned)}** {', '.join(unassigned)} |",
        f"| Milestone references not defined in tracker | **{len(unknown_ms)}** "
        f"{', '.join(f'{a}→{b}' for a, b in unknown_ms)} |",
        f"| Dependency references to unknown requirement IDs | **{len(unknown_deps)}** "
        f"{', '.join(f'{a}→{b}' for a, b in unknown_deps)} |",
        f"| Duplicate requirement IDs | **{len(dupes)}** {', '.join(dupes)} |",
        f"| Requirements without acceptance criteria | **{len(no_ac)}** {', '.join(no_ac)} |",
        f"| Requirements without source or ENG marker | **{len(no_source)}** {', '.join(no_source)} |",
        f"| Uncovered FEMME.md content lines | **{len(uncovered)}** |",
        f"| Table/format problems | **{len(problems)}** |",
        f"| Broken relative links under docs/ | **{len(links)}** |",
        f"| Milestones with no requirement assigned | {len(empty_ms)} {', '.join(empty_ms)} |",
        "",
        "## Requirements per phase",
        "",
        "| Phase | Requirements |",
        "|---|---|",
    ]
    for p in sorted(phase_reqs, key=lambda x: int(x[1:])):
        cov.append(f"| {p} | {len(phase_reqs[p])} |")
    cov += ["", "## Requirements per milestone", "", "| Milestone | Title | Count | Requirement IDs |", "|---|---|---|---|"]
    for m in sorted(set(ms_reqs) | set(milestones), key=lambda m: tuple(map(int, m[1:].split(".")))):
        cov.append(f"| {m} | {md_escape(milestones.get(m, '**undefined**'))} | {len(ms_reqs.get(m, ()))} | "
                   f"{', '.join(sorted(ms_reqs.get(m, ())))} |")
    if problems or links:
        cov += ["", "## Problems", ""] + [f"- {p}" for p in problems] + [f"- broken link {l}" for l in links]
    (DOCS / "roadmap" / "COVERAGE-REPORT.md").write_text("\n".join(cov) + "\n", encoding="utf-8")

    failures = len(uncovered) + len(unassigned) + len(unknown_ms) + len(unknown_deps) + len(dupes) \
        + len(no_ac) + len(no_source) + len(problems) + len(links)
    print(f"requirements={len(reqs)} uncovered_lines={len(uncovered)} unassigned={len(unassigned)} "
          f"deferred={len(deferred)} unknown_ms={len(unknown_ms)} unknown_deps={len(unknown_deps)} dupes={len(dupes)} "
          f"no_ac={len(no_ac)} problems={len(problems)} broken_links={len(links)}")
    for p in problems[:40]:
        print("  problem:", p)
    for l in links[:40]:
        print("  link:", l)
    if uncovered:
        print("  uncovered lines:", uncovered[:80])
    for a, b in unknown_deps[:40]:
        print("  unknown dep:", a, "->", b)
    for a, b in unknown_ms[:40]:
        print("  unknown milestone:", a, "->", b)
    return 1 if (check_only and failures) else 0


if __name__ == "__main__":
    sys.exit(main())
