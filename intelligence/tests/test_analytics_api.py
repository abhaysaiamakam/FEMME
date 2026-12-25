"""The cycle analytics routes: authentication, limits, privacy of errors and logs, hostile payloads, budgets (M7.3 stage B)."""

from __future__ import annotations

import hashlib
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from random import Random

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.reproductive.analytics.api import CYCLE_ANALYTICS_PATH, CYCLE_PATTERNS_PATH
from app.reproductive.analytics.contracts import CycleAnalyticsOutput, PatternsOutput
from app.reproductive.analytics.evaluation import build_input
from app.reproductive.api import MAX_ANALYSIS_BODY_BYTES

TOKEN = "test-analytics-token"
PATHS = [(CYCLE_ANALYTICS_PATH, CycleAnalyticsOutput), (CYCLE_PATTERNS_PATH, PatternsOutput)]
INTERVALS = [28, 29, 27, 30, 28, 29, 28, 27, 29, 28]
client = TestClient(app)
both = pytest.mark.parametrize(("path", "model"), PATHS, ids=["analytics", "patterns"])


@pytest.fixture(autouse=True)
def token(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", TOKEN)


def post(path: str, content: bytes | str, *, token: str | None = TOKEN, content_type: str | None = "application/json"):
    headers = {}
    if token is not None:
        headers["X-Femme-Service-Token"] = token
    if content_type is not None:
        headers["Content-Type"] = content_type
    return client.post(path, content=content, headers=headers)


def valid_body(intervals=INTERVALS) -> bytes:
    return build_input(intervals).model_dump_json().encode()


@both
def test_a_valid_request_gets_an_answer_and_the_hash_of_exactly_what_was_received(path, model):
    raw = valid_body()
    response = post(path, raw)
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    model.model_validate(response.json())
    assert response.json()["request_sha256"] == hashlib.sha256(raw).hexdigest()
    spaced = raw.replace(b",", b", ")
    other = post(path, spaced).json()
    assert other["request_sha256"] == hashlib.sha256(spaced).hexdigest() != response.json()["request_sha256"]
    assert {k: v for k, v in other.items() if k != "request_sha256"} == {k: v for k, v in response.json().items() if k != "request_sha256"}


@both
def test_the_same_request_always_gets_the_same_bytes(path, model):
    raw = valid_body()
    assert post(path, raw).content == post(path, raw).content


@both
def test_authentication_is_required_and_checked_before_anything_about_the_body(path, model, monkeypatch):
    assert post(path, valid_body(), token=None).status_code == 401
    assert post(path, valid_body(), token="wrong").status_code == 401
    assert post(path, b"not json", token="wrong", content_type="text/plain").status_code == 401
    assert post(path, b"x" * (MAX_ANALYSIS_BODY_BYTES + 1), token="wrong").status_code == 401
    monkeypatch.delenv("FEMME_INTELLIGENCE_TOKEN")
    assert post(path, valid_body()).status_code == 503


@both
@pytest.mark.parametrize("content_type", [None, "text/plain", "application/xml", "multipart/form-data"])
def test_only_json_is_accepted(path, model, content_type):
    assert post(path, valid_body(), content_type=content_type).status_code == 415


@both
def test_the_size_limit_applies_to_the_declared_length_and_the_bytes_actually_sent(path, model):
    assert post(path, b"").status_code == 400
    assert client.post(path, content=b"{}", headers={"X-Femme-Service-Token": TOKEN, "Content-Type": "application/json", "Content-Length": "999999999"}).status_code in (413, 400, 422)
    assert post(path, b"[" + b"0," * MAX_ANALYSIS_BODY_BYTES + b"0]").status_code == 413


@both
def test_validation_errors_say_where_and_what_never_the_value(path, model):
    body = json.loads(valid_body())
    body["analysis_date"] = "SENTINEL-DATE"
    body["cycle_history"][0]["id"] = ""
    body["cycle_history"][1]["SENTINEL_KEY"] = "SENTINEL-VALUE"
    response = post(path, json.dumps(body))
    assert response.status_code == 422 and "SENTINEL" not in response.text
    assert all(set(item) == {"loc", "type"} for item in response.json()["errors"])


@both
def test_fertility_parameters_are_not_part_of_this_request_and_are_refused(path, model):
    body = json.loads(valid_body())
    body["fertility"] = {"luteal_phase_days": 14}
    response = post(path, json.dumps(body))
    assert response.status_code == 422 and "luteal" not in response.text


@both
def test_a_malformed_variability_rule_is_refused_without_echoing_it(path, model):
    for rule in ({"window_cycles": "SENTINEL", "max_range_days": 7}, {"window_cycles": 2, "max_range_days": 7}, {"window_cycles": 6}, {"window_cycles": 6, "max_range_days": 0}, {"window_cycles": 6, "max_range_days": 7, "extra": 1}):
        body = json.loads(valid_body())
        body["variability_rule"] = rule
        response = post(path, json.dumps(body))
        assert response.status_code == 422 and "SENTINEL" not in response.text, rule


@both
def test_a_repeated_json_key_is_refused_after_authentication_and_never_echoed(path, model):
    raw = valid_body()
    doubled = raw[:-1] + b',"analysis_date":"2026-01-01","SENTINEL_KEY":1,"SENTINEL_KEY":2}'
    response = post(path, doubled)
    assert response.status_code == 422 and response.json()["errors"] == [{"loc": [], "type": "duplicate_key"}]
    assert b"SENTINEL" not in response.content and post(path, doubled, token="wrong").status_code == 401


@both
def test_garbage_bodies_are_refused_not_crashed_on(path, model):
    for raw in [b"not json", b"{", b"[]", b"null", b"123", b'"text"', b"\xff\xfe\x00\x01", b"{" * 5000, b"[" * 100_000, b'{"a":' * 10_000]:
        assert post(path, raw).status_code in (400, 422), raw[:20]


@both
def test_nothing_from_the_payload_reaches_the_logs(path, model, caplog, capsys):
    sentinel = "SENTINEL-IDENTIFIER-91d4"
    body = json.loads(valid_body())
    for record in body["cycle_history"]:
        record["id"] = sentinel + record["id"]
    with caplog.at_level(logging.DEBUG):
        assert post(path, json.dumps(body)).status_code == 200
        assert post(path, json.dumps(dict(body, analysis_date=sentinel))).status_code == 422
    captured = capsys.readouterr()
    assert sentinel not in caplog.text and sentinel not in captured.out and sentinel not in captured.err


@both
def test_concurrent_requests_do_not_interfere(path, model):
    bodies = [valid_body([28 + (i % 4), 29, 27, 30, 28, 29, 28, 27]) for i in range(24)]
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda raw: post(path, raw).content, bodies))
    assert results == [post(path, raw).content for raw in bodies]


@both
def test_seeded_fuzzing_never_produces_a_server_error(path, model):
    rng = Random(20261207)
    base = json.loads(build_input(INTERVALS, spotting_cycle_days=[None, 13, 14, 15, 17] + [None] * 6).model_dump_json())
    base["variability_rule"] = {"window_cycles": 6, "max_range_days": 7}
    pool = [None, True, False, 0, -1, 10**30, -(10**30), 1.5, float("1e308"), "", " ", "x" * 1000, "\u0000", "😀", "2026-02-29", "9999-12-31", "0000-01-01", [], {}, [None], {"a": {"b": []}}]

    def mutate(value):
        if isinstance(value, dict):
            copy = {k: mutate(v) for k, v in value.items()}
            if copy and rng.random() < 0.02:
                copy[rng.choice(list(copy))] = rng.choice(pool)
            if rng.random() < 0.02:
                copy[rng.choice(["x", "__proto__", "id", "period_start", "fertility"])] = rng.choice(pool)
            if copy and rng.random() < 0.01:
                del copy[rng.choice(list(copy))]
            return copy
        if isinstance(value, list):
            copy = [mutate(v) for v in value]
            if rng.random() < 0.03:
                copy.append(rng.choice(pool))
            if copy and rng.random() < 0.05:
                copy.pop(rng.randrange(len(copy)))
            return copy
        return rng.choice(pool) if rng.random() < 0.01 else value

    statuses = set()
    for _ in range(300):
        response = post(path, json.dumps(mutate(base), allow_nan=False))
        statuses.add(response.status_code)
        assert response.status_code in (200, 422), response.status_code
        if response.status_code == 200:
            model.model_validate(response.json())
    assert statuses == {200, 422}


def _large(cycles: int, observations: int) -> bytes:
    start, records, current = date(1990, 1, 1), [], date(1990, 1, 1)
    for index in range(cycles):
        record = {"id": f"c{index}", "period_start": current.isoformat(), "period_end": (current + timedelta(days=4)).isoformat(), "source": "USER_ENTERED", "verification": "USER_CONFIRMED"}
        records.append(record)
        last = current
        current += timedelta(days=28 + (index % 5) - 2)
    spotting = [
        {"id": f"o{i}", "type": "SPOTTING", "observed_on": (start + timedelta(days=(i % cycles) * 28 + 10)).isoformat(), "value_code": "PRESENT", "source": "USER_ENTERED", "verification": "USER_CONFIRMED", "cycle_record_id": f"c{i % cycles}"}
        for i in range(observations)
    ]
    return json.dumps({"analysis_date": (last + timedelta(days=5)).isoformat(), "cycle_history": records, "observations": spotting}).encode()


@pytest.mark.parametrize(("name", "cycles", "observations", "seconds"), [("typical", 12, 100, 0.25), ("heavy", 100, 2000, 0.5), ("maximum", 500, 5000, 1.0)])
@both
def test_each_route_stays_inside_its_budget_at_the_limits_the_contract_allows(path, model, name, cycles, observations, seconds):
    raw = _large(cycles, observations)
    assert len(raw) < MAX_ANALYSIS_BODY_BYTES
    started = time.perf_counter()
    response = post(path, raw)
    elapsed = time.perf_counter() - started
    assert response.status_code == 200, name
    assert elapsed < seconds, f"{name}: {elapsed:.3f}s over the {seconds}s ceiling"
