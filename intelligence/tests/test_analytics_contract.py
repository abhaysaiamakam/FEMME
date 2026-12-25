"""Contract between the backend and the cycle analytics routes (M7.3 stage B, NFR-005).

Shared files in ``contracts/intelligence/``; the backend replays the same files against the real service (stage C).

- ``cycle-analytics.request.json``: how the backend calls the two routes, and the limits it must respect.
- ``fixtures/cycle-analytics/<scenario>.request.json`` with ``.analytics.response.json`` and ``.patterns.response.json``:
  a request and the exact answers the two routes give for it.

Run with ``FEMME_UPDATE_CONTRACTS=1`` to regenerate after an intended change, then review the diff; never edit by hand.
"""

from __future__ import annotations

import json
import os
from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.reproductive.analytics.api import CYCLE_ANALYTICS_PATH, CYCLE_PATTERNS_PATH
from app.reproductive.analytics.contracts import (
    CycleAnalyticsInput,
    CycleAnalyticsOutput,
    PatternsOutput,
)
from app.reproductive.analytics.evaluation import build_input
from app.reproductive.api import ANALYSIS_MEDIA_TYPE, MAX_ANALYSIS_BODY_BYTES

CONTRACT_DIR = Path(__file__).resolve().parents[2] / "contracts" / "intelligence"
FIXTURES = CONTRACT_DIR / "fixtures" / "cycle-analytics"
TOKEN = "test-femme-contract-token"
UPDATE = os.environ.get("FEMME_UPDATE_CONTRACTS") == "1"
client = TestClient(app)


def _record(identifier: str, start: date, end_days: int | None = 4, *, verification: str = "USER_CONFIRMED") -> dict:
    out = {"id": identifier, "period_start": start.isoformat(), "source": "USER_ENTERED", "verification": verification}
    if end_days is not None:
        out["period_end"] = (start + timedelta(days=end_days)).isoformat()
    return out


def _body(records: list[dict], observations: list[dict] | None = None, analysis_date: str = "2026-12-31", **extra) -> CycleAnalyticsInput:
    return CycleAnalyticsInput.model_validate({"analysis_date": analysis_date, "cycle_history": records, "observations": observations or [], **extra})


def _starts(first: date, gaps: list[int]) -> list[date]:
    out = [first]
    for gap in gaps:
        out.append(out[-1] + timedelta(days=gap))
    return out


def _with_rule(intervals: list[int], window: int, limit: float) -> CycleAnalyticsInput:
    data = build_input(intervals).model_dump(mode="json")
    data["variability_rule"] = {"window_cycles": window, "max_range_days": limit}   # SYNTHETIC test values, not a rule
    return CycleAnalyticsInput.model_validate(data)


def _period_trend() -> CycleAnalyticsInput:
    starts = _starts(date(2026, 1, 1), [28] * 7)
    return _body([_record(f"c{i}", day, length - 1) for i, (day, length) in enumerate(zip(starts, [3, 4, 4, 5, 5, 6, 6, 7], strict=True))])


SCENARIOS: dict[str, CycleAnalyticsInput] = {
    "steady-ten-cycles": build_input([28, 29, 27, 30, 28, 29, 28, 27, 29, 28]),
    "lengthening-eight": build_input([26, 27, 28, 29, 30, 31, 32, 33]),
    "shortening-eight": build_input([33, 32, 31, 30, 29, 28, 27, 26]),
    "noisy-no-trend": build_input([28, 31, 27, 30, 28, 32, 27, 29, 31, 28]),
    "period-length-trend": _period_trend(),
    "long-history-sixty": build_input([28 + (i % 5) - 2 for i in range(60)]),
    "unlogged-period": build_input([28, 28, 28, 28, 56, 28, 28]),
    "exclusions-of-every-kind": _body(
        [
            _record("ok1", date(2026, 1, 1)), _record("inverted", date(2026, 1, 20), -5), _record("ok2", date(2026, 1, 29)),
            _record("rejected", date(2026, 2, 10), 2, verification="REJECTED"), _record("ok3", date(2026, 2, 26)),
            _record("future", date(2027, 6, 1)), _record("dup", date(2026, 3, 20)), _record("dup", date(2026, 3, 21)),
        ],
        analysis_date="2026-04-10",
    ),
    "overlap-and-merge": _body(
        [
            _record("c0", date(2026, 1, 1)), _record("c1", date(2026, 1, 29)), _record("c1b", date(2026, 1, 31)),
            _record("c2", date(2026, 2, 26)), _record("c3", date(2026, 3, 26)), _record("m", date(2026, 4, 1), 2),
        ],
        analysis_date="2026-05-01",
    ),
    "leap-year-lengths": _body([_record(f"c{i}", day) for i, day in enumerate([date(2024, 1, 30), date(2024, 2, 28), date(2024, 3, 28), date(2024, 4, 25), date(2025, 12, 20), date(2026, 1, 17)])]),
    "unverified-records": _body([_record(f"c{i}", day, verification="UNVERIFIED") for i, day in enumerate(_starts(date(2026, 1, 1), [28] * 5))], analysis_date="2026-06-30"),
    "no-history": _body([]),
    "two-cycles": build_input([28]),
    "pregnancy-context": CycleAnalyticsInput.model_validate({**build_input([28, 29, 27, 30, 28, 29, 28]).model_dump(mode="json"), "context": {"ongoing_pregnancy": True}}),
    "variability-flag-exceeded": _with_rule([28, 29, 27, 35, 28, 29], 6, 7),
    "variability-flag-within": _with_rule([28, 29, 27, 35, 28, 29], 6, 8),
    "variability-flag-window-not-full": _with_rule([28, 29, 27], 6, 7),
    "recurring-long-cycles": build_input([28] * 9 + [35, 35, 35]),
    "recurring-short-cycles": build_input([28] * 9 + [22, 22, 22]),
    "recurring-spotting": build_input([28] * 8, spotting_cycle_days=[None, 13, 14, 15, 17, None, None, None, None]),
    "spotting-without-period-end": CycleAnalyticsInput.model_validate({
        **(data := build_input([28] * 8, spotting_cycle_days=[13] * 5 + [None] * 4).model_dump(mode="json")),
        "cycle_history": [{k: v for k, v in record.items() if k != "period_end"} for record in data["cycle_history"]],
    }),
}


def _write_or_compare(path: Path, text: str) -> None:
    if UPDATE:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return
    assert path.read_text() == text, f"{path.name} is out of date: regenerate with FEMME_UPDATE_CONTRACTS=1"


def _post(path: str, raw: bytes):
    return client.post(path, content=raw, headers={"Content-Type": ANALYSIS_MEDIA_TYPE, "X-Femme-Service-Token": TOKEN})


def test_transport_contract_matches_the_service():
    expected = {
        "description": "How the backend calls the cycle analytics routes (M7.3, NFR-005). Checked by both test suites; change only with both sides.",
        "method": "POST",
        "routes": {"analytics": CYCLE_ANALYTICS_PATH, "patterns": CYCLE_PATTERNS_PATH},
        "tokenHeader": "X-Femme-Service-Token",
        "mediaType": ANALYSIS_MEDIA_TYPE,
        "maxBodyBytes": MAX_ANALYSIS_BODY_BYTES,
        "limits": {"cycleRecords": 500, "observations": 5000, "contraceptionMethods": 16},
        "request": "the reproductive request without fertility parameters, plus an optional variability_rule (window_cycles and max_range_days from an approved registry rule; absent means the variability flag is inactive and nothing is guessed)",
        "integrity": "response.request_sha256 is the SHA-256 (hex) of the exact request bytes the service received",
        "stateless": "nothing is stored; the answer depends only on the request bytes",
        "errors": {"401": "wrong or missing token", "413": "body too large", "415": "not application/json", "422": "invalid request or a repeated JSON key: only locations and error types, never values"},
    }
    _write_or_compare(CONTRACT_DIR / "cycle-analytics.request.json", json.dumps(expected, indent=2, sort_keys=True) + "\n")
    for path in (CYCLE_ANALYTICS_PATH, CYCLE_PATTERNS_PATH):
        operation = app.openapi()["paths"][path]["post"]
        assert {p["name"] for p in operation["parameters"] if p["in"] == "header"} == {"X-Femme-Service-Token"}
        schema = operation["requestBody"]["content"][ANALYSIS_MEDIA_TYPE]["schema"]
        assert schema["properties"]["cycle_history"]["maxItems"] == 500 and schema["properties"]["observations"]["maxItems"] == 5000


@pytest.mark.parametrize("name", sorted(SCENARIOS))
def test_scenario_fixtures_are_this_services_real_answers(name, monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", TOKEN)
    request_path = FIXTURES / f"{name}.request.json"
    _write_or_compare(request_path, json.dumps(json.loads(SCENARIOS[name].model_dump_json()), indent=2, sort_keys=True) + "\n")
    raw = request_path.read_bytes()
    CycleAnalyticsInput.model_validate_json(raw)
    for suffix, path, model in (("analytics", CYCLE_ANALYTICS_PATH, CycleAnalyticsOutput), ("patterns", CYCLE_PATTERNS_PATH, PatternsOutput)):
        response = _post(path, raw)
        assert response.status_code == 200
        model.model_validate(response.json())
        assert response.json()["request_sha256"] is not None
        _write_or_compare(FIXTURES / f"{name}.{suffix}.response.json", json.dumps(response.json(), indent=2, sort_keys=True) + "\n")


def test_the_scenarios_cover_every_kind_of_outcome():
    def load(name: str, suffix: str) -> dict:
        return json.loads((FIXTURES / f"{name}.{suffix}.response.json").read_text())

    analytics = {name: load(name, "analytics") for name in SCENARIOS}
    patterns = {name: load(name, "patterns") for name in SCENARIOS}
    assert {a["status"] for a in analytics.values()} == {"GENERATED", "INSUFFICIENT_DATA"}
    directions = {t["direction"] for a in analytics.values() for t in a["trends"]}
    assert {"LENGTHENING", "SHORTENING", "NO_CLEAR_TREND", None} <= directions
    assert {a["variability_flag"]["status"] for a in analytics.values()} == {"FLAG_INACTIVE", "EVALUATED", "INSUFFICIENT_DATA"}
    assert {a["variability_flag"]["exceeds_threshold"] for a in analytics.values()} == {None, True, False}
    states = {row["state"] for a in analytics.values() for row in a["history"]}
    assert states == {"INCLUDED", "EXCLUDED", "MERGED_AS_SAME_PERIOD"}
    reasons = {row["exclusion_reason"] for a in analytics.values() for row in a["history"]} - {None}
    assert {"INVALID_PERIOD_ORDER", "REJECTED_RECORD", "FUTURE_DATED_RECORD", "DUPLICATE_RECORD", "OVERLAPPING_PERIOD"} <= reasons
    limits = {code for a in analytics.values() for code in a["limitations"]}
    assert {"NO_USABLE_HISTORY", "PROBABLE_UNLOGGED_PERIOD_SET_ASIDE", "OVERLAPPING_RECORDS_CONSOLIDATED", "UNVERIFIED_RECORDS_INCLUDED", "PERIOD_END_MISSING"} <= limits
    present = {(r["kind"]) for p in patterns.values() for r in p["results"] if r["status"] == "PRESENT"}
    assert present == {"RECURRING_SHORT_CYCLES", "RECURRING_LONG_CYCLES", "RECURRING_SPOTTING_TIMING"}
    assert {r["status"] for p in patterns.values() for r in p["results"]} == {"PRESENT", "NOT_PRESENT", "INSUFFICIENT_DATA"}


def test_the_leap_year_fixture_has_the_lengths_worked_out_by_hand():
    body = json.loads((FIXTURES / "leap-year-lengths.analytics.response.json").read_text())
    assert [row["interval_to_next_days"] for row in body["history"]] == [29, 29, 28, 604, 28, None]


def test_the_openapi_for_the_backend_routes_includes_both_routes():
    from tests.test_backend_contract import BACKEND_PATHS

    assert CYCLE_ANALYTICS_PATH in BACKEND_PATHS and CYCLE_PATTERNS_PATH in BACKEND_PATHS
