"""Performance budget of the reproductive analysis (M7.2 D16): measured, recorded, and held by a generous ceiling.

Measured on the developer machine on 2026-12-06 (see docs/engineering/M7.2-STAGE-B.md): the engine takes about 1 ms
for a typical history and about 25 ms for the maximum the contract allows (500 cycle records, 5 000 observations);
the whole HTTP request about 40 ms. The ceilings below are an order of magnitude looser so a slow CI runner does not
flake, and tight enough to catch an accidental quadratic-or-worse change.
"""

from __future__ import annotations

import json
import time
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.reproductive.api import ANALYSIS_PATH
from app.reproductive.contracts.inputs import ReproductiveIntelligenceInput
from app.reproductive.contracts.outputs import AnalysisStatus
from app.reproductive.prediction.engine import analyse

TOKEN = "test-performance-token"
client = TestClient(app)


def history(cycles: int, observations: int, *, overlapping: bool = False) -> dict:
    start = date(1990, 1, 1)
    records, current = [], start
    for index in range(cycles):
        record = {"id": f"c{index}", "period_start": current.isoformat(), "source": "USER_ENTERED", "verification": "USER_CONFIRMED"}
        if index < cycles - 1:
            record["period_end"] = (current + timedelta(days=4 + (3 if overlapping and index % 2 else 0))).isoformat()
        records.append(record)
        latest = current
        current += timedelta(days=28 + (index % 5) - 2)
    observed = [
        {
            "id": f"o{index}", "type": "BASAL_BODY_TEMPERATURE", "observed_on": (start + timedelta(days=(index % cycles) * 28)).isoformat(),
            "numeric_value": "36.5", "temperature_unit": "CELSIUS", "source": "DEVICE_IMPORTED", "verification": "UNVERIFIED",
            "cycle_record_id": f"c{index % cycles}",
        }
        for index in range(observations)
    ]
    return {"analysis_date": (latest + timedelta(days=5)).isoformat(), "cycle_history": records, "observations": observed}


CASES = [
    ("typical", history(12, 300), 0.05, 0.25),
    ("heavy", history(100, 2000), 0.25, 0.5),
    ("maximum", history(500, 5000), 0.5, 1.0),
    ("maximum with overlapping periods", history(500, 5000, overlapping=True), 0.5, 1.0),
]


@pytest.mark.parametrize(("name", "body", "engine_seconds", "http_seconds"), CASES, ids=[case[0] for case in CASES])
def test_the_analysis_stays_inside_its_budget(name, body, engine_seconds, http_seconds, monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", TOKEN)
    raw = json.dumps(body).encode()
    model = ReproductiveIntelligenceInput.model_validate_json(raw)

    started = time.perf_counter()
    output = analyse(model)
    assert time.perf_counter() - started < engine_seconds
    assert output.status in {AnalysisStatus.GENERATED, AnalysisStatus.INSUFFICIENT_DATA}

    started = time.perf_counter()
    response = client.post(ANALYSIS_PATH, content=raw, headers={"Content-Type": "application/json", "X-Femme-Service-Token": TOKEN})
    assert time.perf_counter() - started < http_seconds
    assert response.status_code == 200
    assert response.json()["status"] == "GENERATED"           # the benchmark exercises the full path, not an early exit
