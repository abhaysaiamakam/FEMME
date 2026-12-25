"""Service-to-service authentication shared by every internal route."""

from __future__ import annotations

import hmac
import os

from fastapi import HTTPException


def verify_service_token(
    supplied_token: str | None,
) -> None:
    """Accepts FEMME_INTELLIGENCE_TOKEN, and during a rotation also FEMME_INTELLIGENCE_TOKEN_PREVIOUS.

    The previous token exists only so the two services can be restarted one after the other without a refused call in
    between (M6.1 GOV-061, docs/security/SECRET-ROTATION.md). It is never accepted on its own: without a current token
    the service answers 503 as before.
    """
    expected_token = os.getenv("FEMME_INTELLIGENCE_TOKEN")

    if not expected_token:
        raise HTTPException(
            status_code=503,
            detail="Internal processing authentication is not configured",
        )

    previous_token = os.getenv("FEMME_INTELLIGENCE_TOKEN_PREVIOUS") or ""
    supplied = supplied_token or ""

    # Both comparisons always run, so the time taken does not say which token was close.
    matches_current = hmac.compare_digest(supplied.encode(), expected_token.encode())
    matches_previous = bool(previous_token) and hmac.compare_digest(supplied.encode(), previous_token.encode())

    if not supplied or not (matches_current or matches_previous):
        raise HTTPException(
            status_code=401,
            detail="Unauthorized",
        )
