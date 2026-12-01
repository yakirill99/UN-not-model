"""Events: discriminated union of event classes with schema_version; upcasters for old formats.

Every change the engine makes is an event (ROADMAP, principle 5). Events are the source
for debugging, replays, analytics and LLM experiments, so the schema is versioned and
old logs must always be readable.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import Field, TypeAdapter

from arena.engine.state import ArenaModel

EVENT_SCHEMA_VERSION = 1


class Event(ArenaModel):
    """Common envelope. Subclasses override ``type`` with a Literal and add payload fields."""

    type: str
    schema_version: int = EVENT_SCHEMA_VERSION
    round: int = Field(ge=1)
    actor: str | None = Field(default=None, description="Country id that caused the event")
    target: str | None = Field(default=None, description="Country or city id affected")


class OrderRejected(Event):
    type: Literal["order_rejected"] = "order_rejected"
    action: str
    reason: str
    detail: dict[str, Any] = Field(default_factory=dict)


class BudgetSpent(Event):
    type: Literal["budget_spent"] = "budget_spent"
    action: str
    amount: int = Field(ge=0)
    budget_after: int


class CityInvested(Event):
    type: Literal["city_invested"] = "city_invested"
    development_before: int
    development_after: int


class EcologyChanged(Event):
    type: Literal["ecology_changed"] = "ecology_changed"
    cause: str
    delta: int
    ecology_after: int


class LifeLevelComputed(Event):
    type: Literal["life_level_computed"] = "life_level_computed"
    life_level: int = Field(ge=0, description="1/100 of a percent")


class IncomeCredited(Event):
    type: Literal["income_credited"] = "income_credited"
    amount: int = Field(ge=0)
    budget_after: int


class AidTransferred(Event):
    """``actor`` sent ``amount`` to ``target``; it lands in the recipient's aid_pending."""

    type: Literal["aid_transferred"] = "aid_transferred"
    amount: int = Field(ge=1)


class TechDeveloped(Event):
    type: Literal["tech_developed"] = "tech_developed"
    tech: str


class ShieldBuilt(Event):
    type: Literal["shield_built"] = "shield_built"


class BombsProduced(Event):
    type: Literal["bombs_produced"] = "bombs_produced"
    count: int = Field(ge=1)
    bombs_pending_after: int


class NuclearStrike(Event):
    """A bomb launched by ``actor`` at city ``target``; ``observe`` hides the actor."""

    type: Literal["nuclear_strike"] = "nuclear_strike"
    outcome: Literal["absorbed", "destroyed", "already_destroyed"]


class CityDestroyed(Event):
    type: Literal["city_destroyed"] = "city_destroyed"
    cause: str


class SanctionApplied(Event):
    """``actor`` sanctions country ``target``: every alive city loses ``delta`` development."""

    type: Literal["sanction_applied"] = "sanction_applied"
    delta: int


class LaughAwarded(Event):
    """The host named ``target`` the funniest team of the round."""

    type: Literal["laugh_awarded"] = "laugh_awarded"
    bonus: int
    laugh_after: int


class CharismaAwarded(Event):
    """v2: the host named ``target`` the most vivid team; it gains stability (GAME_RULES_2.md 4)."""

    type: Literal["charisma_awarded"] = "charisma_awarded"
    bonus: int
    stability_after: int


class StabilityChanged(Event):
    """v2: the round's stability update with its breakdown (GAME_RULES_2.md 4, 17).

    Every term is public: the расшифровка is what lets a team understand «почему
    упала устойчивость» without doing any math itself.
    """

    type: Literal["stability_changed"] = "stability_changed"
    value_before: int
    value_after: int
    dynamics: int = 0
    level_effect: int = 0
    shocks: int = 0
    actions: int = 0


class PowerChanged(Event):
    """v2: stability hit 0 — the government falls (GAME_RULES_2.md 4, «Смена власти»).

    The team does not leave the game: the budget halves, strikes are refused the
    next round and stability restarts from ``stability_reset``.
    """

    type: Literal["power_changed"] = "power_changed"
    stability_reset: int
    budget_after: int


class RatingUpdated(Event):
    """v2: the investment rating recomputed (GAME_RULES_2.md 5) — public news."""

    type: Literal["rating_updated"] = "rating_updated"
    score: int
    level: str
    weight: int


class ClimateThreshold(Event):
    """v2: a climate threshold crossed (GAME_RULES_2.md 7).

    ``level``: unstable (30-59 %), catastrophe (1-29 %) or collapse (0 %). In the
    unstable band ``target`` is the city that lost development; in a catastrophe
    it is the country that lost stability.
    """

    type: Literal["climate_threshold"] = "climate_threshold"
    level: Literal["unstable", "catastrophe", "collapse"]
    development_delta: int = 0
    stability_delta: int = 0


class PrivateInvestmentsCredited(Event):
    """v2: the country's share of the world pool of private capital (GAME_RULES_2.md 5).

    Private like ``IncomeCredited``: only the recipient sees the amount.
    """

    type: Literal["private_investments_credited"] = "private_investments_credited"
    amount: int
    pool: int
    budget_after: int


class ResolutionMoved(Event):
    """v2: a UN Security Council resolution was moved to the vote (GAME_RULES_2.md 6).

    Public from the moment it is on the table — the debate happens in the room,
    the engine only records what was moved.
    """

    type: Literal["resolution_moved"] = "resolution_moved"
    resolution: str
    target: str | None = None
    proposed_by: str


class ResolutionDecided(Event):
    """v2: the vote's result — adopted or rejected, with the full tally.

    Votes are public (GAME_RULES_2.md 6, «голоса публичные и объявляются в
    новостях"): the room sees who voted what, and a permanent member's «against»
    is the veto that killed it.
    """

    type: Literal["resolution_decided"] = "resolution_decided"
    resolution: str
    target: str | None = None
    adopted: bool
    votes_for: list[str] = Field(default_factory=list)
    votes_against: list[str] = Field(default_factory=list)
    abstentions: list[str] = Field(default_factory=list)
    veto_by: str | None = None


class ResolutionBroken(Event):
    """v2: a country broke an adopted resolution — the engine publishes the
    violation and the price (GAME_RULES_2.md 6, «Нарушение резолюций»)."""

    type: Literal["resolution_broken"] = "resolution_broken"
    breaker: str
    resolution: str


class ResolutionEffects(Event):
    """v2: what an adopted resolution did to the world this round (the target
    sees itself named; the numbers are public)."""

    type: Literal["resolution_effects"] = "resolution_effects"
    resolution: str
    target: str | None = None
    stability_delta: int = 0
    rating_delta: int = 0
    amount: int = 0


class EventCardRevealed(Event):
    """v2.1: the round's world event card is on the table (GAME_RULES_2.md 8).

    Public by design: the whole room plans under the same card. The card's id,
    emoji and title ride along so every feed renders the same headline; the
    engine's pick is deterministic (event_cards.pick_event_card), so the journal
    entry always matches what the room saw while the orders were open.
    """

    type: Literal["event_card_revealed"] = "event_card_revealed"
    card_id: str
    emoji: str = ""
    title: str
    replaced: bool = False


EventEffectKind = Literal[
    "stability", "budget", "development", "rating", "arsenal", "aid_stability"
]


class EventCardEffect(Event):
    """v2.1: what the round's event card did to one country or city (GAME_RULES_2.md 8).

    The card's numbers are public knowledge (every table read the same card), so
    the effect carries no secrets: ``effect`` names the kind, ``delta`` is the
    move (stability points, dollars, development, rating points), ``amount`` is
    the aid that reached the disaster's victim.
    """

    type: Literal["event_card_effect"] = "event_card_effect"
    card_id: str
    effect: EventEffectKind
    delta: int = 0
    amount: int = 0


class RoundEnded(Event):
    """Per-country wrap-up: pending bombs and aid released, sanctions reset."""

    type: Literal["round_ended"] = "round_ended"
    bombs_released: int
    aid_credited: int
    sanctions_lifted: int
    budget_after: int


AnyEvent = Annotated[
    OrderRejected
    | BudgetSpent
    | CityInvested
    | EcologyChanged
    | LifeLevelComputed
    | IncomeCredited
    | AidTransferred
    | TechDeveloped
    | ShieldBuilt
    | BombsProduced
    | NuclearStrike
    | CityDestroyed
    | SanctionApplied
    | LaughAwarded
    | CharismaAwarded
    | StabilityChanged
    | PowerChanged
    | RatingUpdated
    | ClimateThreshold
    | PrivateInvestmentsCredited
    | ResolutionMoved
    | ResolutionDecided
    | ResolutionBroken
    | ResolutionEffects
    | EventCardRevealed
    | EventCardEffect
    | RoundEnded,
    Field(discriminator="type"),
]

EventList = TypeAdapter(list[AnyEvent])


def dump_events(events: list[Event]) -> list[dict[str, Any]]:
    return [e.model_dump(mode="json") for e in events]


def load_events(raw: list[dict[str, Any]]) -> list[AnyEvent]:
    """Parse a stored log, upcasting old schema versions first."""
    return EventList.validate_python([_upcast(item) for item in raw])


def _upcast(item: dict[str, Any]) -> dict[str, Any]:
    version = item.get("schema_version", 1)
    if version > EVENT_SCHEMA_VERSION:
        raise ValueError(f"event schema {version} is newer than supported {EVENT_SCHEMA_VERSION}")
    # Upcasters go here as the schema evolves: while version < CURRENT: item = _v1_to_v2(item)
    return item
