"""The cycle analytics routes (M7.3 stage B): descriptive history, variability and trends, and recurring patterns.

Two stateless, deterministic routes with the same conventions as the analysis route (internal network only, service
token first, JSON only, size limit on the bytes received, repeated keys refused, errors give locations and types and
never a value, nothing stored or logged, the response carries the hash of the exact request bytes). They are
computed on request from the records the backend sends; the backend owns consent, scope and storage.
"""

from __future__ import annotations

import hashlib

from fastapi import APIRouter, Header, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import ValidationError

from app.reproductive.analytics.contracts import (
    CycleAnalyticsInput,
    CycleAnalyticsOutput,
    PatternsOutput,
)
from app.reproductive.analytics.engine import analyse_cycles, detect_patterns
from app.reproductive.api import (
    ANALYSIS_MEDIA_TYPE,
    _sanitised_errors,
    has_repeated_keys,
    invalid_request,
    read_analysis_body,
)

CYCLE_ANALYTICS_PATH = "/internal/v1/reproductive/cycle-analytics"
CYCLE_PATTERNS_PATH = "/internal/v1/reproductive/cycle-patterns"

router = APIRouter()

_REQUEST_BODY = {
    "requestBody": {
        "required": True,
        "content": {ANALYSIS_MEDIA_TYPE: {"schema": CycleAnalyticsInput.model_json_schema()}},
    }
}


async def _handle(request: Request, response: Response, token: str | None, run):
    raw = await read_analysis_body(request, token)
    if has_repeated_keys(raw):
        return invalid_request([{"loc": [], "type": "duplicate_key"}])
    try:
        payload = CycleAnalyticsInput.model_validate_json(raw)
    except ValidationError as error:
        return invalid_request(_sanitised_errors(error))
    output = await run_in_threadpool(run, payload)
    response.headers["Cache-Control"] = "no-store"
    return output.model_copy(update={"request_sha256": hashlib.sha256(raw).hexdigest()})


@router.post(CYCLE_ANALYTICS_PATH, response_model=CycleAnalyticsOutput, openapi_extra=_REQUEST_BODY)
async def cycle_analytics(
    request: Request,
    response: Response,
    x_femme_service_token: str | None = Header(default=None, alias="X-Femme-Service-Token"),
):
    return await _handle(request, response, x_femme_service_token, analyse_cycles)


@router.post(CYCLE_PATTERNS_PATH, response_model=PatternsOutput, openapi_extra=_REQUEST_BODY)
async def cycle_patterns(
    request: Request,
    response: Response,
    x_femme_service_token: str | None = Header(default=None, alias="X-Femme-Service-Token"),
):
    return await _handle(request, response, x_femme_service_token, detect_patterns)
