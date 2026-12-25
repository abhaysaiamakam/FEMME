"""M11.3 stage C: the cross-condition analyses route and the contract it shares with the backend."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.cross_condition.api import CROSS_CONDITION_ANALYSES_PATH
from app.main import app

FIXTURES = Path(__file__).resolve().parents[3] / "contracts" / "intelligence" / "fixtures" / "cross-condition"
UPDATE = os.environ.get("FEMME_UPDATE_CONTRACTS") == "1"
TOKEN = "synthetic-test-token-not-a-secret"


@pytest.fixture(autouse=True)
def _token(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", TOKEN)


client = TestClient(app)


def post(body: bytes, token: str | None = TOKEN, media: str = "application/json"):
    headers = {"Content-Type": media}
    if token:
        headers["X-Femme-Service-Token"] = token
    return client.post(CROSS_CONDITION_ANALYSES_PATH, content=body, headers=headers)


def request() -> bytes:
    return (FIXTURES / "analyses.request.json").read_bytes()


def test_the_shared_request_gets_exactly_the_shared_answer():
    response = post(request())
    assert response.status_code == 200
    body = response.json()
    assert body.pop("request_sha256") == hashlib.sha256(request()).hexdigest()
    assert response.headers["cache-control"] == "no-store"
    path = FIXTURES / "analyses.response.json"
    text = json.dumps(body, indent=2, sort_keys=True) + "\n"
    if UPDATE:
        path.write_text(text)
    assert path.read_text() == text, "regenerate with FEMME_UPDATE_CONTRACTS=1"


def results() -> dict[str, dict]:
    return {item["id"]: item for item in post(request()).json()["results"]}


def test_only_the_window_test_states_a_verdict():
    found = results()
    assert found["t0"]["verdict"] == "MORE_THAN_EXPECTED"
    for key in ("t2", "t3", "t4", "t5"):
        assert not {"verdict", "p_value", "interval_low", "interval_high", "slope"} & set(found[key]), key
    assert found["t3"]["earlier_median"] == 4.0 and found["t3"]["later_median"] == 7.0
    assert found["t5"]["positions"] == ["ABOVE_HER_USUAL", "WITHIN_HER_USUAL"]
    assert found["t6"]["status"] == "NOT_ENOUGH_DATA"


def test_exposure_tests_of_one_request_are_corrected_together():
    one = {"id": "t0", "kind": "exposure", "days_with_event_in": 6, "days_with_event": 12, "days_in": 60, "days": 336, "alpha": 0.05, "min_events": 1}
    alone = post(json.dumps({"contract": "cxi-analyses/1", "tests": [one]}).encode()).json()["results"][0]
    others = [{**one, "id": f"t{i}", "days_with_event_in": 2} for i in range(1, 6)]
    together = post(json.dumps({"contract": "cxi-analyses/1", "tests": [one, *others]}).encode()).json()["results"][0]
    assert (alone["verdict"], together["verdict"]) == ("MORE_THAN_EXPECTED", "NO_CLEAR_DIFFERENCE")
    assert alone["p_value"] == together["p_value"]


@pytest.mark.parametrize(
    "tests",
    [
        [{"id": "t0", "kind": "frequency", "counts": [1], "note": "SENTINEL"}],
        [{"id": "her-name", "kind": "frequency", "counts": [1]}],
        [{"id": "t0", "kind": "frequency", "counts": [-1]}],
        [{"id": "t0", "kind": "frequency", "counts": [1.5]}],
        [{"id": "t0", "kind": "frequency", "counts": [1]}, {"id": "t0", "kind": "frequency", "counts": [1]}],
        [{"id": "t0", "kind": "exposure", "days_with_event_in": 5, "days_with_event": 2, "days_in": 10, "days": 100, "alpha": 0.05, "min_events": 1}],
        [{"id": "t0", "kind": "pair", "first": [1, 2], "second": [1], "min_pairs": 1}],
        [{"id": "t0", "kind": "series", "values": ["SENTINEL"]}],
        [{"id": "t0", "kind": "exposure", "days_with_event_in": 1, "days_with_event": 2, "days_in": 10, "days": 100, "min_events": 1}],
        [{"id": "t0", "kind": "correlation", "values": [1]}],
        [],
    ],
)
def test_refuses_anything_else_without_echoing_a_value(tests):
    response = post(json.dumps({"contract": "cxi-analyses/1", "tests": tests}).encode())
    assert response.status_code == 422, tests
    assert "SENTINEL" not in response.text and "her-name" not in response.text


def test_refuses_without_the_token_another_media_type_and_repeated_keys():
    assert post(request(), token=None).status_code == 401
    assert post(request(), token="wrong").status_code == 401
    assert post(request(), media="text/plain").status_code == 415
    assert post(b'{"contract":"cxi-analyses/1","contract":"cxi-analyses/1","tests":[]}').status_code == 422


def one(test: dict) -> dict:
    response = post(json.dumps({"contract": "cxi-analyses/1", "tests": [test]}).encode())
    assert response.status_code == 200, response.text
    return response.json()["results"][0]


def test_a_pair_below_its_minimum_or_a_series_of_one_is_not_enough_data():
    short = one({"id": "t0", "kind": "pair", "first": [1, 2, 3, 4], "second": [2, 1, 4, 3], "min_pairs": 5})
    assert (short["status"], short["tau"], short["pairs"]) == ("NOT_ENOUGH_DATA", None, 4)
    single = one({"id": "t0", "kind": "series", "values": [3]})
    assert (single["status"], single["points"], single["median"]) == ("NOT_ENOUGH_DATA", 1, None)


def test_a_repeated_key_is_refused_even_when_the_body_would_otherwise_be_valid():
    body = b'{"contract":"cxi-analyses/1","tests":[{"id":"t0","kind":"frequency","counts":[1],"counts":[2]}]}'
    assert post(body).status_code == 422

