"""The pattern discovery route (M11.6 stage B): the token, hostile payloads, numbers only, and nothing echoed."""

from __future__ import annotations

import hashlib
import json
import logging

import pytest
from fastapi.testclient import TestClient

from app.discovery.api import DISCOVERY_PATH
from app.main import app

TOKEN = "test-discovery-token"
client = TestClient(app)


@pytest.fixture(autouse=True)
def token(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", TOKEN)


def body(**changes):
    definition = {
        "pairs": [[0, 1]],
        "first_offset": 0,
        "last_offset": 1,
        "episode_free_days": 1,
        "alpha": 0.05,
        "look_days": 182,
        "min_span_days": 182,
        "min_logged_share": 0.5,
        "min_events": 8,
        "min_anchor_events": 8,
        "min_period_starts": 4,
        "cycle_edges": [-13, -6, -2, 4, 11],
        "block_days": 91,
        "recent_days": 365,
        "recent_alpha": 0.05,
    } | changes.pop("definition", {})
    a = list(range(3, 360, 10))
    return {
        "contract": "cxi-discovery/1",
        "definition": definition,
        "definition_version": 1,
        "logged": list(range(364)),
        "things": [a, [day + 1 for day in a]],
        "period_starts": [],
        "excluded": [],
        "as_of": 363,
        "mode": "PAST_MENOPAUSE",
    } | changes


def post(content, *, token=TOKEN, content_type="application/json"):
    raw = content if isinstance(content, bytes) else json.dumps(content).encode()
    headers = {"Content-Type": content_type} | ({} if token is None else {"X-Femme-Service-Token": token})
    return client.post(DISCOVERY_PATH, content=raw, headers=headers), raw


def test_it_answers_with_positions_counts_and_the_hash_of_what_it_received():
    response, raw = post(body())
    assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
    answer = response.json()
    assert answer["status"] == "SEARCHED" and answer["pairs_searched"] == 1
    assert answer["results"] == [{"first": 0, "second": 1, "code": "STATED", "events": 36, "hits": 36, "days": 364, "window_days": 72, "expected": 0.0}]
    assert (answer["first_day"], answer["end_day"]) == (0, 364)
    assert answer["profiles"] == [] and answer["results"][0]["expected"] == 0.0
    assert answer["request_sha256"] == hashlib.sha256(raw).hexdigest()


def test_the_version_is_passed_on():
    later = body(definition_version=100_000)
    assert post(later)[0].json()["results"][0]["code"] == "STATED"
    faint = {"things": [list(range(3, 360, 30)), [day + 1 for day in range(3, 250, 30)]], "definition": {"min_events": 8, "min_anchor_events": 8}}
    assert post(body(**faint))[0].json()["results"][0]["code"] == "STATED"
    assert post(body(definition_version=100_000, **faint))[0].json()["results"][0]["code"] == "NOT_BEYOND_CHANCE"


CYCLING = {"smoothing_width": 2, "prior_days": 2, "block_prior_events": 1, "block_scale_limit": 4, "longest_cycle_days": 45, "reach_days": 20, "min_complete_cycles": 4}


def test_a_mode_is_stated_and_its_settings_go_with_it():
    for bad in ({"mode": "ANYONE"}, {"mode": None}, {"mode": "CYCLING"}, {"cycling": CYCLING}, {"mode": "CYCLING", "cycling": {**CYCLING, "smoothing_width": 4}},
                {"mode": "CYCLING", "cycling": {**CYCLING, "block_scale_limit": 0.5}}, {"mode": "CYCLING", "cycling": {**CYCLING, "note": "x"}}):
        assert post(body(**bad))[0].status_code == 422, bad
    again = post(body(mode="CYCLING", cycling=CYCLING, period_starts=list(range(5, 364, 28))))[0]
    assert again.status_code == 200 and again.json()["status"] in ("SEARCHED", "TOO_FEW_CYCLES")


def test_only_a_woman_past_menopause_is_searched_in_that_mode():
    # days up to a period she had are left alone, and the rest searched
    response, _ = post(body(period_starts=[100], definition={"min_span_days": 1}))
    assert response.json()["status"] == "SEARCHED" and response.json()["first_day"] >= 100


@pytest.mark.parametrize("token_given", [None, "wrong"])
def test_without_the_token_nothing_is_read(token_given):
    response, _ = post(body(), token=token_given)
    assert response.status_code == 401


@pytest.mark.parametrize(
    "bad",
    [
        {"definition": {"pairs": [[0, 0]]}},
        {"definition": {"pairs": [[0, 2]]}},
        {"definition": {"alpha": 0.9}},
        {"definition": {"min_logged_share": 0}},
        {"definition": {"cycle_edges": [4, -2]}},
        {"definition": {"recent_alpha": 0.9}},
        {"definition": {"recent_days": 0}},
        {"definition_version": 0},
        {"definition": {"window": "secret-word"}},
        {"things": []},
        {"logged": ["2026-01-02"]},
        {"past_menopause": "yes"},
        {"name": "secret-word"},
        {"contract": "cxi-discovery/2"},
    ],
    ids=str,
)
def test_what_is_not_the_contract_is_refused_and_not_echoed(bad, caplog):
    with caplog.at_level(logging.DEBUG):
        response, _ = post(body(**bad))
    assert response.status_code == 422
    for text in ("secret-word", "2026-01-02"):
        assert text not in response.text and text not in caplog.text


def test_a_repeated_key_and_another_media_type_are_refused():
    raw = json.dumps(body()).replace('"as_of": 363', '"as_of": 363, "as_of": 10').encode()
    assert post(raw)[0].status_code == 422
    assert post(body(), content_type="text/plain")[0].status_code == 415
