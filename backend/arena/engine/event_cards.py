"""The world events deck: picking the round's card (GAME_RULES_2.md 8, v2.1 sprint 1).

The card of round N is a pure function of (rules deck, party seed, round number,
host replacement): ``RngFactory(seed, N).for_system("events")`` draws it with the
weights from the yaml. Two readers therefore always agree — the service shows the
card to the room while the orders are open, and the engine applies exactly that
card at resolution time. The host's «Другое событие» re-draws from its own stream
(``events_replace``), so the base draw — and every other system's numbers — never
shift. Random card effects (the disaster's city, the leak's victim) use a third
stream (``events_effects``).

This module is the one place that picks a card: anything that needs to know the
round's event reads ``ctx.event_card`` (set once in ``pipeline.resolve_round``)
or calls ``pick_event_card`` — never draws its own.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from arena.engine.rng import RngFactory
from arena.engine.rules import RuleSet

if TYPE_CHECKING:  # country and card types live in modules that import this one
    from arena.engine.rules import EventCard
    from arena.engine.state import Country

from arena.engine.math import round_half_away

#: Stream of the round's base card draw.
EVENT_STREAM = "events"
#: Stream of the host's re-draw («Другое событие»).
REPLACE_STREAM = "events_replace"
#: Stream of the in-engine random effects of a card (disaster city, leak victim).
EFFECTS_STREAM = "events_effects"


def pick_event_card(
    rules: RuleSet,
    seed: int,
    round_no: int,
    replaced: bool = False,
    chosen: str | None = None,
) -> EventCard | None:
    """The card of round ``round_no``: weighted choice, deterministic in (seed, round).

    ``None`` when the rules have no deck (v1, v2.0): the mechanic is off and the
    round has no event. ``replaced`` re-draws from the host's own stream — the
    plan's wording: the same deck, a fresh RNG branch. ``chosen`` (репорт
    2026-12-08) is the host's manual pick: a deck id that overrides BOTH streams,
    so the room plans under exactly the card the host put on the table.
    """
    p = rules.params.events
    if p is None:
        return None
    if chosen is not None:
        for card in p.deck:
            if card.id == chosen:
                return card
        raise ValueError(f"event_choice {chosen!r} is not in the deck")
    rng = RngFactory(seed, round_no).for_system(REPLACE_STREAM if replaced else EVENT_STREAM)
    total = sum(card.weight for card in p.deck)
    roll = int(rng.integers(total))
    upto = 0
    for card in p.deck:
        upto += card.weight
        if roll < upto:
            return card
    raise AssertionError("unreachable: weighted roll past the deck")


def adjusted_cost(
    rules: RuleSet,
    action_id: str,
    cost: int,
    card_id: str | None,
    country: Country | None = None,
) -> int:
    """The action's price this round: cards and traits move it.

    The pandemic makes the social program cheaper (100$), the science conference
    discounts nuclear research (GAME_RULES_2.md 8). v2.1 (PLAN_v2.1.md спринт 2):
    «Экологическая традиция» takes a percent off the eco program's price. Budget
    and ``legal_actions`` both go through here, so the form's price and the money
    actually spent always agree.
    """
    out = cost
    if (
        country is not None
        and rules.is_v2()
        and country.has("eco_tradition")
        and action_id == "eco_program"
    ):
        out -= round_half_away(out * rules.params.traits.eco_discount_percent, 100)
    if card_id is None:
        return out
    p = rules.params.events
    if p is None:
        return out
    if action_id == "social_program" and card_id == "pandemic":
        return p.pandemic_social_cost
    if action_id == "nuclear_tech" and card_id == "science_conference":
        return max(0, out - p.research_discount)
    return out
