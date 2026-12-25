"""Scores the histories of m11_3_exposure_generate.mjs with the service's own method and prints the tables."""

import json
import sys
from collections import defaultdict
from functools import cache

from app.cross_condition import methods


@cache
def verdict(inside: int, total: int, days_in: int, days: int, minimum: int) -> str:
    return methods.against_exposure(inside, total, days_in, days, alpha="0.05", min_events=minimum).verdict.value


cells: dict = defaultdict(lambda: [0, 0, 0, 0])
for line in sys.stdin:
    scenario, window, counting, size, test = json.loads(line)
    cell = cells[(window, counting, scenario, size)]
    cell[0] += 1
    if test is None:
        cell[3] += 1
        continue
    found = verdict(test["days_with_event_in"], test["days_with_event"], test["days_in"], test["days"], test["min_events"])
    cell[1] += found == "MORE_THAN_EXPECTED"
    cell[2] += found == "LESS_THAN_EXPECTED"
    cell[3] += found == "NOT_ENOUGH_DATA"

sizes = sorted({key[3] for key in cells})
for window in dict.fromkeys(key[0] for key in cells):
    print(f"\n### Window: {window}\n")
    print("Share of histories reported as more OR less than expected (and, in brackets, share with too few events to test).\n")
    print("| scenario | counting | " + " | ".join(f"{n} cycles" for n in sizes) + " |")
    print("|---|---|" + "---|" * len(sizes))
    for counting, scenario in dict.fromkeys((key[1], key[2]) for key in cells if key[0] == window):
        row = []
        for n in sizes:
            total, more, less, none = cells[(window, counting, scenario, n)]
            row.append(f"{(more + less) / total:.3f} ({none / total:.2f})")
        print(f"| {scenario} | {counting} | " + " | ".join(row) + " |")
