"""System registry, build_pipeline(rules) and resolve_round(state, orders, rules, seed).

``resolve_round`` is the only entry point of the engine and it is pure: the input
state is never modified, the same inputs always give the same output.
"""

from __future__ import annotations

from typing import Any

from arena.engine.event_cards import pick_event_card
from arena.engine.events import Event
from arena.engine.orders import OrderBook
from arena.engine.rng import RngFactory
from arena.engine.rules import RuleSet
from arena.engine.state import GameState
from arena.engine.systems import SYSTEMS, RoundContext, System


class PipelineError(ValueError):
    """The rules name a system the engine does not have."""


def build_pipeline(rules: RuleSet) -> list[System]:
    missing = [name for name in rules.pipeline if name not in SYSTEMS]
    if missing:
        raise PipelineError(
            f"rules {rules.version} use unregistered systems {missing}; "
            f"registered: {sorted(SYSTEMS)}"
        )
    return [SYSTEMS[name](rules) for name in rules.pipeline]


def resolve_round(
    state: GameState,
    orders: OrderBook,
    rules: RuleSet,
    seed: int,
    prev_events: list[dict[str, Any]] | None = None,
) -> tuple[GameState, list[Event]]:
    """Apply every system of ``rules.pipeline`` in order to a copy of ``state``.

    ``prev_events`` (v2, GAME_RULES_2.md 6): the PREVIOUS round's raw events,
    for the «Расследование удара» UN resolution. Optional and empty in engine
    tests; the service layer owns the game's history and passes it here.
    """
    pipeline = build_pipeline(rules)  # fail before touching anything
    work = state.model_copy(deep=True)
    # v2.1 (GAME_RULES_2.md 8): the round's card is picked ONCE, here, so every
    # system reads the same card from ``ctx`` no matter its pipeline position —
    # the budget (first) must price the pandemic's social program exactly like
    # the events system (between sanctions and climate) applies its effects.
    # ``None`` in games without the deck: v1 and v2.0 behave exactly as before.
    event_card = pick_event_card(
        rules, seed, state.round, orders.host.event_replaced, chosen=orders.host.event_choice
    )
    ctx = RoundContext(
        rules=rules,
        rng=RngFactory(seed, state.round),
        round=state.round,
        approved={c.id: orders.for_country(c.id) for c in state.countries},
        prev_events=prev_events or [],
        event_card=event_card,
        event_replaced=orders.host.event_replaced,
    )
    events: list[Event] = []
    for system in pipeline:
        events.extend(system.apply(work, orders, ctx))
    return work, events
