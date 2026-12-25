"""Contract between the backend and the reproductive analysis route (M7.2, NFR-005).

Shared files in ``contracts/intelligence/``; the backend checks the same files (stage C).

- ``reproductive-analysis.request.json``: how the backend calls the route, and the limits it must respect.
- ``fixtures/reproductive/<scenario>.request.json`` and ``.response.json``: a request and the exact answer this
  service gives for it. They double as the golden cases of the backend's `cycle-prediction` analysis: the
  backend replays each request against the service in CI and compares.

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
from app.reproductive.api import (
    ANALYSIS_MEDIA_TYPE,
    ANALYSIS_PATH,
    MAX_ANALYSIS_BODY_BYTES,
)
from app.reproductive.contracts.inputs import ReproductiveIntelligenceInput
from app.reproductive.contracts.outputs import ReproductiveIntelligenceOutput
from tests.reproductive.builders import (
    charted_cycle,
    fertility_payload,
    ovulation_test,
    payload,
)

CONTRACT_DIR = Path(__file__).resolve().parents[2] / "contracts" / "intelligence"
FIXTURES = CONTRACT_DIR / "fixtures" / "reproductive"
TOKEN = "test-femme-contract-token"
UPDATE = os.environ.get("FEMME_UPDATE_CONTRACTS") == "1"
client = TestClient(app)

SCENARIOS = {
    "steady-ten-cycles": payload([28, 29, 27, 30, 28, 29, 28, 27, 29, 28], elapsed=5),
    "steady-late-period": payload([28, 29, 27, 30, 28, 29, 28, 27, 29, 28], elapsed=29),
    "lengthening-fourteen-cycles": payload(list(range(24, 38)), elapsed=4),
    "alternating-sixteen-cycles": payload([26, 38] * 8, elapsed=3),
    "unlogged-period": payload([28, 29, 27, 56, 28, 29, 28], elapsed=6),
    "three-cycles": payload([28, 29, 28], elapsed=2),
    "too-little-history": payload([28, 28], elapsed=2),
    "pregnancy": payload([28, 29, 27, 30], elapsed=2, context={"ongoing_pregnancy": True}),
    "hormonal-contraception": payload([28, 29, 27, 30, 28, 29], elapsed=2, context={"active_contraception": ["COMBINED_PILL"]}),
    "unverified-records": payload([28, 29, 27, 30, 28, 29], elapsed=2, verification="UNVERIFIED"),
    # Fertility (REP-040). The parameters are SYNTHETIC test values, not a rule and not guidance.
    "fertility-calendar-only": fertility_payload([28, 29, 27, 30, 28, 29, 28, 27, 29, 28], elapsed=5),
    "fertility-temperature-shift": fertility_payload([28, 29, 27, 30, 28, 29, 28, 27, 29, 28], elapsed=24, observations=charted_cycle(date(2026, 1, 1) + timedelta(days=sum([28, 29, 27, 30, 28, 29, 28, 27, 29, 28])), 25, shift_from_day=15)),
    "fertility-ovulation-test": fertility_payload([24, 40, 26, 38, 25, 41], elapsed=12, observations=[ovulation_test("lh-1", date(2026, 1, 1) + timedelta(days=sum([24, 40, 26, 38, 25, 41]) + 11), True)]),
    "fertility-withheld": fertility_payload([24, 40, 26, 38, 25, 41], elapsed=5),
    "fertility-pregnancy": fertility_payload([28, 29, 27, 30, 28, 29], elapsed=5, context={"ongoing_pregnancy": True}),
    "fertility-contraception": fertility_payload([28, 29, 27, 30, 28, 29], elapsed=5, context={"active_contraception": ["COMBINED_PILL"]}),
}


def _write_or_compare(path: Path, text: str) -> None:
    if UPDATE:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return
    assert path.read_text() == text, f"{path.name} is out of date: regenerate with FEMME_UPDATE_CONTRACTS=1"


def _post(raw: bytes):
    return client.post(ANALYSIS_PATH, content=raw, headers={"Content-Type": ANALYSIS_MEDIA_TYPE, "X-Femme-Service-Token": TOKEN})


def test_transport_contract_matches_the_service():
    expected = {
        "description": "How the backend calls the reproductive analysis route (M7.2, NFR-005). Checked by both test suites; change only with both sides.",
        "method": "POST",
        "path": ANALYSIS_PATH,
        "tokenHeader": "X-Femme-Service-Token",
        "mediaType": ANALYSIS_MEDIA_TYPE,
        "maxBodyBytes": MAX_ANALYSIS_BODY_BYTES,
        "limits": {"cycleRecords": 500, "observations": 5000, "contraceptionMethods": 16},
        "fertility": "optional request field, present only for a fertility analysis: the numeric parameters of an approved registry rule; absent means the next-period analysis; no parameter has a default",
        "integrity": "response.request_sha256 is the SHA-256 (hex) of the exact request bytes the service received",
        "errors": {"401": "wrong or missing token", "413": "body too large", "415": "not application/json", "422": "invalid request: only locations and error types, never values"},
    }
    _write_or_compare(CONTRACT_DIR / "reproductive-analysis.request.json", json.dumps(expected, indent=2, sort_keys=True) + "\n")
    operation = app.openapi()["paths"][ANALYSIS_PATH]["post"]
    assert {p["name"] for p in operation["parameters"] if p["in"] == "header"} == {"X-Femme-Service-Token"}
    request_schema = operation["requestBody"]["content"][ANALYSIS_MEDIA_TYPE]["schema"]
    assert request_schema["properties"]["cycle_history"]["maxItems"] == expected["limits"]["cycleRecords"]
    assert request_schema["properties"]["observations"]["maxItems"] == expected["limits"]["observations"]
    assert request_schema["properties"]["context"]["$ref"].endswith("ReproductiveContext")


@pytest.mark.parametrize("name", sorted(SCENARIOS))
def test_scenario_fixtures_are_this_services_real_answers(name, monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", TOKEN)
    request_text = json.dumps(json.loads(SCENARIOS[name].model_dump_json()), indent=2, sort_keys=True) + "\n"
    request_path = FIXTURES / f"{name}.request.json"
    _write_or_compare(request_path, request_text)

    raw = request_path.read_bytes()
    ReproductiveIntelligenceInput.model_validate_json(raw)          # the fixture is itself a valid request
    response = _post(raw)
    assert response.status_code == 200
    ReproductiveIntelligenceOutput.model_validate(response.json())
    assert response.json()["request_sha256"] is not None
    _write_or_compare(FIXTURES / f"{name}.response.json", json.dumps(response.json(), indent=2, sort_keys=True) + "\n")


def test_the_scenarios_cover_every_kind_of_outcome():
    statuses = {}
    for name in SCENARIOS:
        body = json.loads((FIXTURES / f"{name}.response.json").read_text())
        statuses[name] = (body["status"], tuple(body["abstention_reasons"]))
    assert {status for status, _ in statuses.values()} == {"GENERATED", "INSUFFICIENT_DATA", "NOT_APPLICABLE"}
    assert any("PREGNANCY_ONGOING" in reasons for _, reasons in statuses.values())
    flags = {flag for name in SCENARIOS for flag in json.loads((FIXTURES / f"{name}.response.json").read_text())["context_flags"]}
    assert {"PERIOD_OVERDUE", "DRIFT_DETECTED", "PROBABLE_MISSED_LOGS", "HORMONAL_CONTRACEPTION_ACTIVE", "UNVERIFIED_RECORDS_USED", "SMALL_SAMPLE_WIDENED", "CALENDAR_ONLY", "BBT_SHIFT_USED", "LH_SURGE_USED"} <= flags
    assert any("NO_OVULATION_EVIDENCE" in reasons for _, reasons in statuses.values())


def test_the_openapi_for_the_backend_routes_includes_the_analysis_route():
    from tests.test_backend_contract import BACKEND_PATHS

    assert ANALYSIS_PATH in BACKEND_PATHS
