"""The cross-condition analyses route (M11.3 stage C), with the same conventions as the other internal routes: internal
network only, service token first, JSON only, size limit on the bytes received, repeated keys refused, errors give
locations and types and never a value, nothing stored or logged, the response carries the hash of the exact request."""

from __future__ import annotations

import hashlib

from fastapi import APIRouter, Header, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import ValidationError

from app.cross_condition.contracts import AnalysesInput, AnalysesOutput
from app.cross_condition.engine import run
from app.reproductive.api import (
    ANALYSIS_MEDIA_TYPE,
    _sanitised_errors,
    has_repeated_keys,
    invalid_request,
    read_analysis_body,
)

CROSS_CONDITION_ANALYSES_PATH = "/internal/v1/cross-condition/analyses"

router = APIRouter()


@router.post(
    CROSS_CONDITION_ANALYSES_PATH,
    response_model=AnalysesOutput,
    openapi_extra={"requestBody": {"required": True, "content": {ANALYSIS_MEDIA_TYPE: {"schema": AnalysesInput.model_json_schema()}}}},
)
async def analyses(
    request: Request,
    response: Response,
    x_femme_service_token: str | None = Header(default=None, alias="X-Femme-Service-Token"),
):
    raw = await read_analysis_body(request, x_femme_service_token)
    if has_repeated_keys(raw):
        return invalid_request([{"loc": [], "type": "duplicate_key"}])
    try:
        payload = AnalysesInput.model_validate_json(raw)
    except ValidationError as error:
        return invalid_request(_sanitised_errors(error))
    try:
        output = await run_in_threadpool(run, payload)
    except ValueError:
        # counts that contradict each other, or unpaired series: the caller's defect, with no value echoed
        return invalid_request([{"loc": ["tests"], "type": "inconsistent_values"}])
    response.headers["Cache-Control"] = "no-store"
    return output.model_copy(update={"request_sha256": hashlib.sha256(raw).hexdigest()})
