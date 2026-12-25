"""Contract ``cxi-discovery/1`` (M11.6 stage B).

**Only numbers cross** (M11.3 plan D2): day numbers from an origin only the caller knows, things named by their position
in the list, and the settings of an approved search definition. No name, word, record identifier or date is accepted.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field, model_validator

from app.discovery.cycling import MAX_WIDTH
from app.discovery.search import MAX_DAYS, MAX_PAIRS_SEARCHED, Code, Status
from app.reproductive.contracts.inputs import ContractModel

CONTRACT = "cxi-discovery/1"
MAX_THINGS = 2 * MAX_PAIRS_SEARCHED

# days before the caller's origin are possible: a last period she states may be long ago
Day = Annotated[int, Field(ge=-60_000, le=60_000, strict=True)]
Days = Annotated[list[Day], Field(max_length=MAX_DAYS)]
Index = Annotated[int, Field(ge=0, lt=MAX_THINGS, strict=True)]
AtLeastOne = Annotated[int, Field(ge=1, le=MAX_DAYS, strict=True)]
Offset = Annotated[int, Field(ge=0, le=366, strict=True)]
Share = Annotated[float, Field(gt=0, le=1, allow_inf_nan=False)]


class SearchDefinition(ContractModel):
    pairs: Annotated[list[tuple[Index, Index]], Field(min_length=1, max_length=MAX_PAIRS_SEARCHED)]
    first_offset: Offset
    last_offset: Offset
    episode_free_days: AtLeastOne
    alpha: float = Field(gt=0, le=0.5, allow_inf_nan=False)
    look_days: AtLeastOne
    min_span_days: AtLeastOne
    min_logged_share: Share
    min_events: AtLeastOne
    min_anchor_events: AtLeastOne
    min_period_starts: AtLeastOne
    cycle_edges: Annotated[list[Annotated[int, Field(ge=-366, le=366, strict=True)]], Field(min_length=1, max_length=20)]
    block_days: AtLeastOne
    recent_days: AtLeastOne
    recent_alpha: float = Field(gt=0, le=0.5, allow_inf_nan=False)


class CyclingSettings(ContractModel):
    smoothing_width: Annotated[int, Field(ge=0, le=MAX_WIDTH, strict=True)]
    prior_days: AtLeastOne
    block_prior_events: float = Field(gt=0, le=1000, allow_inf_nan=False)
    block_scale_limit: float = Field(ge=1, le=100, allow_inf_nan=False)
    longest_cycle_days: Annotated[int, Field(ge=2, le=MAX_DAYS, strict=True)]
    reach_days: Annotated[int, Field(ge=1, le=366, strict=True)]
    min_complete_cycles: AtLeastOne


class DiscoveryInput(ContractModel):
    contract: Literal["cxi-discovery/1"]
    definition: SearchDefinition
    definition_version: Annotated[int, Field(ge=1, le=100_000, strict=True)]
    logged: Days
    things: Annotated[list[Days], Field(min_length=1, max_length=MAX_THINGS)]
    period_starts: Days
    excluded: Days
    as_of: Day
    # amendment 3: a woman past menopause, or a woman who records her periods. Who is which is the caller's rule.
    mode: Literal["PAST_MENOPAUSE", "CYCLING"]
    cycling: CyclingSettings | None = None


    @model_validator(mode="after")
    def settings_go_with_the_mode(self) -> DiscoveryInput:
        if (self.mode == "CYCLING") != (self.cycling is not None):
            raise ValueError("the settings for cycles go with that mode, and with no other")
        return self


class PairResult(ContractModel):
    first: Index
    second: Index
    code: Code
    events: int
    hits: int
    days: int
    window_days: int
    expected: float


class Profile(ContractModel):
    index: Index
    points: list[tuple[int, float]]


class DiscoveryOutput(ContractModel):
    contract: Literal["cxi-discovery/1"]
    status: Status
    look: int
    pairs_searched: int
    first_day: int
    end_day: int
    results: list[PairResult]
    profiles: list[Profile]
    request_sha256: str = ""
