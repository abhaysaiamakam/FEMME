"""Service token check, including the overlap used while the token is rotated (M6.1 GOV-061)."""

import pytest
from fastapi import HTTPException

from app.core.auth import verify_service_token

CURRENT = "current-token-value"
PREVIOUS = "previous-token-value"


def refused(supplied, status):
    with pytest.raises(HTTPException) as caught:
        verify_service_token(supplied)
    assert caught.value.status_code == status


def test_the_current_token_is_accepted(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", CURRENT)
    monkeypatch.delenv("FEMME_INTELLIGENCE_TOKEN_PREVIOUS", raising=False)
    verify_service_token(CURRENT)


def test_any_other_token_or_none_is_refused(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", CURRENT)
    monkeypatch.delenv("FEMME_INTELLIGENCE_TOKEN_PREVIOUS", raising=False)
    for supplied in (PREVIOUS, "", None, CURRENT + "x", CURRENT[:-1]):
        refused(supplied, 401)


def test_during_a_rotation_both_the_current_and_the_previous_token_are_accepted(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", CURRENT)
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN_PREVIOUS", PREVIOUS)
    verify_service_token(CURRENT)
    verify_service_token(PREVIOUS)
    refused("a-third-token", 401)


def test_an_empty_previous_token_never_lets_an_empty_token_in(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", CURRENT)
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN_PREVIOUS", "")
    refused("", 401)
    refused(None, 401)


def test_the_previous_token_alone_is_not_enough(monkeypatch):
    monkeypatch.delenv("FEMME_INTELLIGENCE_TOKEN", raising=False)
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN_PREVIOUS", PREVIOUS)
    refused(PREVIOUS, 503)


def test_a_non_ascii_token_is_refused_not_an_error(monkeypatch):
    monkeypatch.setenv("FEMME_INTELLIGENCE_TOKEN", CURRENT)
    refused("tökén", 401)
