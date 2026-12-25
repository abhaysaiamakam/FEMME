"""The reproductive analysis route (M7.2, stage B): one stateless, deterministic analysis per request.

Internal network only, authenticated with the service token. The request is the minimal record payload the
backend assembled under the owner's consent; the response is the engine's output, tagged with the hash of the
exact bytes received so the backend can prove the service analysed what it sent. Nothing is stored or logged:
no payload, no value from it, and no echo of rejected input (validation errors give locations and types only).
"""

from __future__ import annotations

import hashlib
import json

from fastapi import APIRouter, Header, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app.core.auth import verify_service_token
from app.reproductive.contracts.inputs import ReproductiveIntelligenceInput
from app.reproductive.contracts.outputs import ReproductiveIntelligenceOutput
from app.reproductive.fertility.engine import analyse_fertility
from app.reproductive.prediction.engine import analyse

ANALYSIS_PATH = "/internal/v1/reproductive/analyses"
ANALYSIS_MEDIA_TYPE = "application/json"
MAX_ANALYSIS_BODY_BYTES = 4 * 1024 * 1024   # 500 cycle records and 5 000 observations fit well inside this
MAX_REPORTED_ERRORS = 20
MAX_REPORTED_LOCATION = 64

router = APIRouter()


class _DuplicateKey(Exception):
    """A JSON object repeated a key."""


def _no_repeated_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    keys = [key for key, _ in pairs]
    if len(set(keys)) != len(keys):
        raise _DuplicateKey
    return dict(pairs)


def has_repeated_keys(raw: bytes) -> bool:
    """True when any object in the document repeats a key, at any depth.

    JSON parsers disagree about repeated keys (first wins, last wins, error), so an ambiguous request is refused
    rather than interpreted. A document that is not JSON at all is not this function's concern: it reports False and
    the schema validation that follows gives the ordinary refusal.
    """

    try:
        json.loads(raw, object_pairs_hook=_no_repeated_keys)
    except _DuplicateKey:
        return True
    except (ValueError, RecursionError):
        return False
    return False


def _sanitised_errors(error: ValidationError) -> list[dict[str, object]]:
    """Where and what kind, never the offending value: input is health data and must not be echoed."""

    reported: list[dict[str, object]] = []
    for item in error.errors(include_input=False, include_url=False, include_context=False)[:MAX_REPORTED_ERRORS]:
        location = [str(part)[:MAX_REPORTED_LOCATION] for part in item["loc"]]
        if item["type"] == "extra_forbidden":
            location[-1] = "<unknown field>"        # the caller's own key name is not echoed either
        reported.append({"loc": location, "type": item["type"]})
    return reported


def invalid_request(errors: list[dict[str, object]]) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={"detail": "Invalid analysis request", "errors": errors},
        headers={"Cache-Control": "no-store"},
    )


async def read_analysis_body(request: Request, token: str | None) -> bytes:
    """Authenticate, then read a JSON request body within the size limit. Shared by every analysis route.

    Order matters and is tested: the token is checked before anything about the body is looked at, the content type
    and declared length before the bytes are read, and the bytes actually received (not the declared length) are what
    the limit applies to.
    """

    verify_service_token(token)

    media_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if media_type != ANALYSIS_MEDIA_TYPE:
        raise HTTPException(status_code=415, detail="Unsupported media type")

    declared = request.headers.get("content-length")
    if declared:
        try:
            declared_size = int(declared)
        except ValueError as error:
            raise HTTPException(status_code=400, detail="Invalid Content-Length") from error
        if declared_size < 0:
            raise HTTPException(status_code=400, detail="Invalid Content-Length")
        if declared_size == 0:
            raise HTTPException(status_code=400, detail="Empty request")
        if declared_size > MAX_ANALYSIS_BODY_BYTES:
            raise HTTPException(status_code=413, detail="Request exceeds the configured limit")

    received = bytearray()
    async for chunk in request.stream():
        received.extend(chunk)
        if len(received) > MAX_ANALYSIS_BODY_BYTES:
            raise HTTPException(status_code=413, detail="Request exceeds the configured limit")
    if not received:
        raise HTTPException(status_code=400, detail="Empty request")
    return bytes(received)




@router.post(
    ANALYSIS_PATH,
    response_model=ReproductiveIntelligenceOutput,
    # The body is read as raw bytes (size-limited, hashed, then validated), so the request schema is declared here.
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {ANALYSIS_MEDIA_TYPE: {"schema": ReproductiveIntelligenceInput.model_json_schema()}},
        }
    },
)
async def reproductive_analysis(
    request: Request,
    response: Response,
    x_femme_service_token: str | None = Header(default=None, alias="X-Femme-Service-Token"),
):
    raw = await read_analysis_body(request, x_femme_service_token)

    if has_repeated_keys(raw):
        return invalid_request([{"loc": [], "type": "duplicate_key"}])

    try:
        payload = ReproductiveIntelligenceInput.model_validate_json(raw)
    except ValidationError as error:
        return invalid_request(_sanitised_errors(error))

    # Fertility parameters come from an approved registry rule; without them this is the next-period analysis.
    output = await run_in_threadpool(analyse_fertility if payload.fertility is not None else analyse, payload)
    response.headers["Cache-Control"] = "no-store"
    return output.model_copy(update={"request_sha256": hashlib.sha256(raw).hexdigest()})
