"""Order models: CountryOrders, HostInput, OrderBook.

Orders are *intent*: what a country asked for. Whether they are affordable or legal
is decided by the engine (budget system, actions.legal_actions), which emits
``OrderRejected`` events instead of raising.
"""

from __future__ import annotations

from typing import Literal

from pydantic import Field, model_validator

from arena.engine.state import ArenaModel


class CountryOrders(ArenaModel):
    invest: list[str] = Field(
        default_factory=list, description="Own city ids; repeat an id to invest several times"
    )
    eco_programs: int = Field(default=0, ge=0)
    nuclear_tech: bool = False
    bombs: int = Field(default=0, ge=0)
    strikes: list[str] = Field(default_factory=list, description="Foreign city ids")
    shields: list[str] = Field(default_factory=list, description="Own city ids")
    sanctions: list[str] = Field(default_factory=list, description="Country ids")
    aid: dict[str, int] = Field(default_factory=dict, description="Country id -> amount")
    social_program: bool = Field(
        default=False, description="v2: support the people, once per round (GAME_RULES_2.md 4)"
    )
    # v2 (GAME_RULES_2.md 6): the UN Security Council vote rides WITH the
    # orders — one proposal and one ballot per country per round.
    resolution: str | None = Field(
        default=None, description="v2: the UN resolution this country moves (id from the menu)"
    )
    resolution_target: str | None = Field(
        default=None, description="v2: the country X the resolution targets"
    )
    resolution2: str | None = Field(
        default=None,
        description="v2.1: the second resolution of the round - legal only for a country "
        "with the diplomatic_tradition trait (GAME_RULES_2.md 9); a filled "
        "field on a country without the trait is rejected",
    )
    resolution2_target: str | None = Field(
        default=None, description="v2.1: the target of the second resolution"
    )
    resolution_vote: Literal["for", "against", "abstain"] | None = Field(
        default=None, description="v2: this country's vote on the resolutions on the table"
    )

    @model_validator(mode="after")
    def _positive_aid(self) -> CountryOrders:
        bad = {k: v for k, v in self.aid.items() if v <= 0}
        if bad:
            raise ValueError(f"aid amounts must be positive: {bad}")
        return self

    @property
    def is_empty(self) -> bool:
        return not (
            self.invest
            or self.eco_programs
            or self.nuclear_tech
            or self.bombs
            or self.strikes
            or self.shields
            or self.sanctions
            or self.aid
            or self.social_program
        )


class HostInput(ArenaModel):
    laugh_winner: str | None = Field(
        default=None,
        description="Country id chosen by the host: the laugh prize in v1, the charisma "
        "of the round (+stability) in v2 — one host pick serves both versions",
    )
    event_replaced: bool = Field(
        default=False,
        description="v2.1: the host pressed «Другое событие» — the round's card re-draws "
        "from its own RNG stream (GAME_RULES_2.md 8)",
    )
    event_choice: str | None = Field(
        default=None,
        description="v2.1: the host picked a SPECIFIC card («Событие вручную») — its deck id "
        "overrides both streams; None keeps the automatic draw (репорт 2026-12-08)",
    )


class OrderBook(ArenaModel):
    orders: dict[str, CountryOrders] = Field(
        default_factory=dict, description="Country id -> orders"
    )
    host: HostInput = Field(default_factory=HostInput)

    def for_country(self, country_id: str) -> CountryOrders:
        """Orders of a country; a country that submitted nothing has empty orders."""
        return self.orders.get(country_id, CountryOrders())
