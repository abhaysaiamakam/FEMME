"""The reproductive analysis route: authentication, limits, privacy of errors and logs, hostile payloads, concurrency."""

from __future__ import annotations

import hashlib
import json
import logging
from concurrent.futures import ThreadPoolExecutor
from random import Random

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.reproductive.api import ANALYSIS_PATH, MAX_ANALYSIS_BODY_BYTES
from app.reproductive.contracts.outputs import ReproductiveIntelligenceOutput
from app.reproductive.prediction.engine import analyse
from tests.reproductive.builders import payload

TOKEN = "test-reproductive-token"
STEADY = [28, 29, 27, 30, 28, 29, 28, 27, 29, 28]
client = TestClient(app)


@pytest.fixture(autouse=True)
def token(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", TOKEN)


def post(content: bytes | str, *, token: str | None = TOKEN, content_type: str | None = "application/json"):
    headers = {}
    if token is not None:
        headers["X-Femme-Service-Token"] = token
    if content_type is not None:
        headers["Content-Type"] = content_type
    return client.post(ANALYSIS_PATH, content=content, headers=headers)


def valid_body(intervals=STEADY, **kwargs) -> bytes:
    return payload(intervals, **kwargs).model_dump_json().encode()


def test_a_valid_request_gets_the_engines_analysis_and_a_hash_of_what_was_received():
    raw = valid_body(elapsed=5)
    response = post(raw)

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["request_sha256"] == hashlib.sha256(raw).hexdigest()
    expected = analyse(payload(STEADY, elapsed=5)).model_dump(mode="json")
    assert {key: value for key, value in body.items() if key != "request_sha256"} == {k: v for k, v in expected.items() if k != "request_sha256"}
    assert ReproductiveIntelligenceOutput.model_validate(body).status.value == "GENERATED"


def test_the_same_request_always_gets_the_same_answer():
    raw = valid_body(elapsed=9)
    assert post(raw).json() == post(raw).json()


def test_withheld_and_suppressed_analyses_are_normal_answers_not_errors():
    short = post(valid_body([28, 28]))
    assert short.status_code == 200 and short.json()["status"] == "INSUFFICIENT_DATA"
    pregnant = post(valid_body(context={"ongoing_pregnancy": True}))
    assert pregnant.status_code == 200 and pregnant.json()["abstention_reasons"] == ["PREGNANCY_ONGOING"]


def test_authentication_is_required_and_checked_before_anything_else(monkeypatch):
    assert post(valid_body(), token=None).status_code == 401
    assert post(valid_body(), token="wrong").status_code == 401
    assert post(valid_body(), token="").status_code == 401
    assert post(b"not json", token="wrong").status_code == 401        # no parsing, no hint, before the token is right
    monkeypatch.delenv("FEMME_INTELLIGENCE_TOKEN")
    assert post(valid_body()).status_code == 503


@pytest.mark.parametrize("content_type", [None, "text/plain", "application/xml", "application/jsonp", "multipart/form-data"])
def test_only_json_is_accepted(content_type):
    assert post(valid_body(), content_type=content_type).status_code == 415


def test_json_with_a_charset_parameter_is_accepted():
    assert post(valid_body(), content_type="application/json; charset=utf-8").status_code == 200


def test_the_size_limit_is_enforced_by_header_and_by_the_bytes_actually_sent():
    assert post(b"").status_code == 400
    assert post(b"x" * (MAX_ANALYSIS_BODY_BYTES + 1)).status_code == 413
    padded = valid_body()[:-1] + b',"x":"' + b"a" * (MAX_ANALYSIS_BODY_BYTES) + b'"}'
    assert post(padded).status_code == 413


def test_validation_errors_say_where_and_what_never_the_value():
    sentinel = "SENTINEL-HEALTH-VALUE-9f3a"
    body = json.loads(valid_body())
    body["cycle_history"][0]["period_start"] = sentinel
    body["cycle_history"][1]["unexpected_field_" + sentinel] = "x"
    body["cycle_history"][2]["verification"] = sentinel
    response = post(json.dumps(body))

    assert response.status_code == 422
    assert sentinel not in response.text
    assert response.headers["cache-control"] == "no-store"
    reported = response.json()["errors"]
    assert reported and all(set(item) == {"loc", "type"} for item in reported)
    assert ["cycle_history", "0", "period_start"] in [item["loc"] for item in reported]


@pytest.mark.parametrize(
    "mutation",
    [
        lambda b: b.update(schema_version="2.0"),
        lambda b: b.update(analysis_date="2026-02-30"),
        lambda b: b.update(analysis_date=20260101),
        lambda b: b.update(cycle_history="nope"),
        lambda b: b.update(cycle_history=[{}] * 3),
        lambda b: b.update(cycle_history=b["cycle_history"] * 60),                       # more than 500 records
        lambda b: b.update(observations=[{"id": "o"}] * 6000),
        lambda b: b.update(context={"ongoing_pregnancy": "maybe"}),
        lambda b: b.update(context={"active_contraception": ["MAGIC"]}),
        lambda b: b.update(context={"extra": 1}),
        lambda b: b.update(unknown=1),
        lambda b: b["cycle_history"][0].update(id=""),
        lambda b: b["cycle_history"][0].update(id="x" * 200),
        lambda b: b["cycle_history"][0].update(period_start="2026-1-01"),
        lambda b: b["cycle_history"][0].update(source="HACKED"),
    ],
)
def test_malformed_requests_are_refused_cleanly(mutation):
    body = json.loads(valid_body())
    mutation(body)
    response = post(json.dumps(body))
    assert response.status_code == 422


def test_garbage_bodies_are_refused_not_crashed_on():
    for raw in [b"not json", b"{", b"[]", b"null", b"123", b'"text"', b"\xff\xfe\x00\x01", b"{" * 5000, b"[" * 100_000, b'{"a":' * 10_000]:
        assert post(raw).status_code in (400, 422), raw[:20]


def test_nothing_from_the_payload_reaches_the_logs(caplog, capsys):
    sentinel = "SENTINEL-IDENTIFIER-77c1"
    body = json.loads(valid_body())
    for record in body["cycle_history"]:
        record["id"] = sentinel + record["id"]
    with caplog.at_level(logging.DEBUG):
        assert post(json.dumps(body)).status_code == 200
        broken = dict(body, analysis_date=sentinel)
        assert post(json.dumps(broken)).status_code == 422
    captured = capsys.readouterr()
    assert sentinel not in caplog.text and sentinel not in captured.out and sentinel not in captured.err


def test_concurrent_requests_do_not_interfere():
    bodies = [valid_body([28 + (i % 4), 29, 27, 30, 28, 29, 28, 27], elapsed=1 + i % 10) for i in range(24)]
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda raw: post(raw).json(), bodies))
    again = [post(raw).json() for raw in bodies]
    assert results == again


def test_seeded_fuzzing_never_produces_a_server_error():
    rng = Random(20261206)
    base = json.loads(valid_body(elapsed=5))
    pool = [None, True, False, 0, -1, 10**30, -(10**30), 1.5, float("1e308"), "", " ", "x" * 1000, "\u0000", "😀", "2026-02-29", "9999-12-31", "0000-01-01", [], {}, [None], {"a": {"b": []}}]

    def mutate(value, depth=0):
        if isinstance(value, dict):
            copy = {k: mutate(v, depth + 1) for k, v in value.items()}
            if copy and rng.random() < 0.02:
                copy[rng.choice(list(copy))] = rng.choice(pool)
            if rng.random() < 0.02:
                copy[rng.choice(["x", "__proto__", "id", "period_start"])] = rng.choice(pool)
            if copy and rng.random() < 0.01:
                del copy[rng.choice(list(copy))]
            return copy
        if isinstance(value, list):
            copy = [mutate(v, depth + 1) for v in value]
            if rng.random() < 0.03:
                copy.append(rng.choice(pool))
            if copy and rng.random() < 0.05:
                copy.pop(rng.randrange(len(copy)))
            return copy
        return rng.choice(pool) if rng.random() < 0.01 else value

    statuses = set()
    for _ in range(300):
        response = post(json.dumps(mutate(base), allow_nan=False))
        statuses.add(response.status_code)
        assert response.status_code in (200, 422), response.status_code
        if response.status_code == 200:
            ReproductiveIntelligenceOutput.model_validate(response.json())
    assert statuses == {200, 422}      # the fuzzer reaches both outcomes


def test_a_request_with_fertility_parameters_is_a_fertility_analysis_and_one_without_is_not(monkeypatch):
    from tests.reproductive.builders import fertility_payload

    plain = post(valid_body(elapsed=5)).json()
    assert {item["type"] for item in plain["predictions"]} == {"NEXT_PERIOD"}
    fertility = post(fertility_payload(STEADY, elapsed=5).model_dump_json().encode())
    assert fertility.status_code == 200
    body = fertility.json()
    assert {item["type"] for item in body["predictions"]} == {"OVULATION", "FERTILE_WINDOW_START", "FERTILE_WINDOW_END"}
    assert body["algorithm_version"].startswith("reproductive-fertility-engine")
    assert all(item["confidence"] is None and item["intervals"][0]["level"] is None for item in body["predictions"])
    ReproductiveIntelligenceOutput.model_validate(body)


def test_malformed_fertility_parameters_are_refused_without_echoing_them():
    body = json.loads(valid_body())
    body["fertility"] = {"luteal_phase_days": "SENTINEL-NUMBER"}
    response = post(json.dumps(body))
    assert response.status_code == 422
    assert "SENTINEL-NUMBER" not in response.text
    assert any(item["loc"][:2] == ["fertility", "luteal_phase_days"] or item["loc"][0] == "fertility" for item in response.json()["errors"])


# ---- repeated JSON keys (TD-78): ambiguous input is refused, never interpreted ----------------------------------------

def _with_repeated_key(raw: bytes, repeat: bytes) -> bytes:
    assert raw.endswith(b"}")
    return raw[:-1] + b"," + repeat + b"}"


@pytest.mark.parametrize("repeat", [b'"analysis_date":"2026-01-01"', b'"schema_version":"1.0"', b'"context":{}'])
def test_a_request_that_repeats_a_top_level_key_is_refused_even_when_the_value_is_the_same_or_harmless(repeat):
    response = post(_with_repeated_key(valid_body(elapsed=5), repeat))
    assert response.status_code == 422
    assert response.json() == {"detail": "Invalid analysis request", "errors": [{"loc": [], "type": "duplicate_key"}]}
    assert response.headers["cache-control"] == "no-store"


def test_a_repeated_key_deep_inside_the_request_is_refused_too():
    body = json.loads(valid_body(elapsed=5))
    raw = json.dumps(body).encode()
    first = body["cycle_history"][0]
    nested = json.dumps(first).encode()
    assert raw.count(nested) == 1
    doubled = nested[:-1] + b',"period_start":"2000-01-01"}'
    assert post(raw.replace(nested, doubled)).status_code == 422
    within_array = json.dumps({**body, "cycle_history": [first, first]}).encode()      # same object twice is not a repeated key
    assert post(within_array).status_code in (200, 422)
    assert b"duplicate_key" not in post(within_array).content


def test_the_refusal_of_a_repeated_key_never_echoes_the_key_or_a_value():
    raw = _with_repeated_key(valid_body(elapsed=5), b'"SENTINEL_KEY":"SENTINEL_VALUE","SENTINEL_KEY":"SENTINEL_OTHER"')
    response = post(raw)
    assert response.status_code == 422 and b"SENTINEL" not in response.content


def test_repeated_keys_are_refused_after_authentication_not_before():
    raw = _with_repeated_key(valid_body(elapsed=5), b'"analysis_date":"2026-01-01"')
    assert post(raw, token="wrong").status_code == 401
    assert post(raw, token=None).status_code == 401


def test_a_request_without_repeated_keys_is_unaffected_and_the_hash_still_covers_the_exact_bytes():
    raw = valid_body(elapsed=5)
    response = post(raw)
    assert response.status_code == 200 and response.json()["request_sha256"] == hashlib.sha256(raw).hexdigest()


def test_the_check_only_reports_repeated_keys_and_leaves_other_malformed_input_to_the_schema():
    from app.reproductive.api import has_repeated_keys

    assert has_repeated_keys(b'{"a":1,"a":2}') and has_repeated_keys(b'{"x":[{"a":1,"a":1}]}') and has_repeated_keys(b'{"a":{"b":1,"b":2}}')
    assert not has_repeated_keys(b'{"a":1,"b":{"a":2}}') and not has_repeated_keys(b'[{"a":1},{"a":2}]')
    for broken in (b"", b"{", b"\xff\xfe", b"[" * 100_000, b'{"a":1,"a":'):
        assert has_repeated_keys(broken) is False
        assert post(broken).status_code in (400, 422)
