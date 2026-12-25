"""The pattern discovery route (M11.6 stage B), with the same conventions as the other internal routes: internal network
only, service token first, JSON only, size limit on the bytes received, repeated keys refused, errors give locations and
types and never a value, nothing stored or logged, the response carries the hash of the exact request."""

from __future__ import annotations

import hashlib
from fractions import Fraction

from fastapi import APIRouter, Header, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import ValidationError

from app.discovery.contracts import (
    CONTRACT,
    DiscoveryInput,
    DiscoveryOutput,
    PairResult,
    Profile,
)
from app.discovery.cycling import Cycling, search_cycling
from app.discovery.search import Definition, search
from app.reproductive.api import (
    ANALYSIS_MEDIA_TYPE,
    _sanitised_errors,
    has_repeated_keys,
    invalid_request,
    read_analysis_body,
)

DISCOVERY_PATH = "/internal/v1/discovery/search"

router = APIRouter()


def run(payload: DiscoveryInput) -> DiscoveryOutput:
    """The things are known here only by their position in the list."""

    d = payload.definition
    if any(index >= len(payload.things) for pair in d.pairs for index in pair):
        raise ValueError("a pair names a thing that was not sent")
    names = [str(index) for index in range(len(payload.things))]
    definition = Definition(
        pairs=tuple((names[a], names[b]) for a, b in d.pairs),
        first_offset=d.first_offset,
        last_offset=d.last_offset,
        episode_free_days=d.episode_free_days,
        # the decimal as it was written, not the nearest binary fraction to it
        alpha=Fraction(str(d.alpha)),
        look_days=d.look_days,
        min_span_days=d.min_span_days,
        min_logged_share=Fraction(str(d.min_logged_share)),
        min_events=d.min_events,
        min_anchor_events=d.min_anchor_events,
        min_period_starts=d.min_period_starts,
        cycle_edges=tuple(d.cycle_edges),
        block_days=d.block_days,
        version=payload.definition_version,
        recent_days=d.recent_days,
        recent_alpha=Fraction(str(d.recent_alpha)),
    )
    if payload.mode == "CYCLING":
        c = payload.cycling
        assert c is not None
        found = search_cycling(
            definition,
            Cycling(
                smoothing_width=c.smoothing_width,
                prior_days=c.prior_days,
                block_prior_events=Fraction(str(c.block_prior_events)),
                block_scale_limit=Fraction(str(c.block_scale_limit)),
                longest_cycle_days=c.longest_cycle_days,
                reach_days=c.reach_days,
                min_complete_cycles=c.min_complete_cycles,
            ),
            payload.logged,
            dict(zip(names, payload.things, strict=True)),
            payload.period_starts,
            payload.excluded,
            payload.as_of,
        )
    else:
        found = search(
            definition,
            payload.logged,
            dict(zip(names, payload.things, strict=True)),
            payload.period_starts,
            payload.excluded,
            payload.as_of,
            past_menopause=True,
        )
    return DiscoveryOutput(
        contract=CONTRACT,
        status=found.status,
        look=found.look,
        pairs_searched=found.pairs_searched,
        first_day=found.first_day,
        end_day=found.end_day,
        results=[
            PairResult(
                first=int(row.first),
                second=int(row.then),
                code=row.code,
                events=row.events,
                hits=row.hits,
                days=row.days,
                window_days=row.window_days,
                expected=float(row.expected),
            )
            for row in found.results
        ],
        profiles=[Profile(index=int(name), points=[(offset, rate) for offset, rate in points]) for name, points in found.patterns.items()],
    )


@router.post(
    DISCOVERY_PATH,
    response_model=DiscoveryOutput,
    openapi_extra={"requestBody": {"required": True, "content": {ANALYSIS_MEDIA_TYPE: {"schema": DiscoveryInput.model_json_schema()}}}},
)
async def discovery(
    request: Request,
    response: Response,
    x_femme_service_token: str | None = Header(default=None, alias="X-Femme-Service-Token"),
):
    raw = await read_analysis_body(request, x_femme_service_token)
    if has_repeated_keys(raw):
        return invalid_request([{"loc": [], "type": "duplicate_key"}])
    try:
        payload = DiscoveryInput.model_validate_json(raw)
    except ValidationError as error:
        return invalid_request(_sanitised_errors(error))
    try:
        output = await run_in_threadpool(run, payload)
    except ValueError:
        # a definition that could weaken the search, or a pair naming nothing: the caller's defect, with no value echoed
        return invalid_request([{"loc": ["definition"], "type": "inconsistent_values"}])
    response.headers["Cache-Control"] = "no-store"
    return output.model_copy(update={"request_sha256": hashlib.sha256(raw).hexdigest()})
