"""v2: UN Security Council resolutions (GAME_RULES_2.md 6).

The round's second new theatre: the debate in the room produces draft
resolutions, the countries vote WITH their orders, and the engine executes
what passed. A resolution needs 3 «for» out of 5 and no «against» from a
permanent member of the Council — the veto is real, except that a permanent
member cannot veto a resolution that targets itself (6.6: they must not be
untouchable). Breaking an adopted moratorium is allowed, but the engine
publishes the violation and prices it.

Only ``v2_core`` games have this system; v1 rules never list it in the
pipeline, so the module is inert there.
"""

from __future__ import annotations

from typing import Any

from arena.engine.events import (
    Event,
    ResolutionBroken,
    ResolutionDecided,
    ResolutionEffects,
)
from arena.engine.orders import CountryOrders, OrderBook
from arena.engine.state import GameState
from arena.engine.systems.base import RoundContext, System, register

# The menu (GAME_RULES_2.md 6). One dict entry per resolution: what it does
# when adopted. ``targeted`` resolutions name a country X in the order.
RESOLUTIONS: dict[str, dict[str, Any]] = {
    "moratorium": {
        "title": "Мораторий на ядерное оружие",
        "emoji": "🕊️",
        "targeted": False,
        "duration_rounds": 2,
        "description": "Запрещено производить ядерные бомбы и разрабатывать ядерную технологию",
    },
    "sanctions_regime": {
        "title": "Режим санкций против страны X",
        "emoji": "❌",
        "targeted": True,
        "duration_rounds": 1,
        "description": "-10 п.п. развития всем городам X, -15 к рейтингу X, -5 к устойчивости X",
    },
    "eco_fund": {
        "title": "Экологический фонд",
        "emoji": "🌍",
        "targeted": False,
        "duration_rounds": 1,
        "description": "Каждая страна платит 10% бюджета, экология +1 п.п. за каждые 10$",
    },
    "humanitarian": {
        "title": "Гуманитарная помощь стране X",
        "emoji": "🤝",
        "targeted": True,
        "duration_rounds": 1,
        "description": "Каждая другая страна платит 100$ стране X, X получает +10 к устойчивости",
    },
    "inspection": {
        "title": "Инспекция МАГАТЭ в страну X",
        "emoji": "🔍",
        "targeted": True,
        "duration_rounds": 1,
        "description": "Арсенал и технологии X раскрываются всем",
    },
    "investigation": {
        "title": "Расследование удара",
        "emoji": "🕵️",
        "targeted": False,
        "duration_rounds": 1,
        "description": (
            "Раскрывается, кто нанёс ядерный удар прошлого раунда, виновник -20 к рейтингу"
        ),
    },
}

# Permanent members of the Security Council (the scenario ids).
PERMANENT = frozenset({"russia", "usa", "france"})


@register("resolutions")
class ResolutionsSystem(System):
    """Collects the votes with the orders, then executes what was adopted."""

    def apply(self, state: GameState, orders: OrderBook, ctx: RoundContext) -> list[Event]:
        events: list[Event] = []

        # Moratorium violations FIRST: a country ordered bombs or the
        # technology anyway. The budget already refused the order; here the
        # engine publishes the violation and prices it (6.7). The check reads
        # the ORIGINAL orders — the budget's approved copy drops the refused
        # weapons, and the violation would otherwise vanish with them. This
        # runs every round an adopted moratorium binds, proposals or not.
        for country in state.countries:
            if country.moratorium_until >= ctx.round:
                o = orders.for_country(country.id)
                if o and (o.bombs > 0 or o.nuclear_tech):
                    country.rating_penalty -= 20
                    country.stability = max(0, country.stability - 5)
                    events.append(
                        ResolutionBroken(
                            round=ctx.round,
                            breaker=country.id,
                            resolution="moratorium",
                        )
                    )

        moved = _docket(state, ctx)
        # The host table caps the docket at two resolutions a round (6.3.1);
        # v2.1: the summit_un card raises the cap for the round (GAME_RULES_2.md 8).
        docket = 2
        if ctx.event_card is not None and ctx.event_card.id == "summit_un":
            p = ctx.rules.params.events
            assert p is not None  # a card implies the deck: the loader keeps them together
            docket = p.summit_docket
        for resolution_id, target in moved[:docket]:
            events.extend(_decide_and_execute(state, ctx, resolution_id, target))
        return events


def _docket(state: GameState, ctx: RoundContext) -> list[tuple[str, str | None]]:
    """The docket: unique resolutions as proposed, in proposal order.

    A later proposal of the same resolution against a different target is a
    different item; a repeat of the same pair is one item (the first proposer
    owns it). v2.1: a country with «Дипломатическая традиция» proposes twice
    (GAME_RULES_2.md 9) — ``resolution2`` of a country WITHOUT the trait is
    never read: the form does not offer it, and a crafted order must not sneak
    an extra item onto the docket.
    """
    seen: set[tuple[str, str | None]] = set()
    out: list[tuple[str, str | None]] = []
    for country in state.countries:
        o = ctx.approved.get(country.id, CountryOrders())
        proposals: list[tuple[str | None, str | None]] = [(o.resolution, o.resolution_target)]
        if country.has("diplomatic_tradition") and ctx.rules.is_v2():
            proposals.append((o.resolution2, o.resolution2_target))
        for resolution_id, target in proposals:
            if resolution_id is None:
                continue
            key = (resolution_id, target)
            if key in seen:
                continue
            seen.add(key)
            out.append(key)
    return out


def _decide_and_execute(
    state: GameState, ctx: RoundContext, resolution_id: str, target: str | None
) -> list[Event]:
    spec = RESOLUTIONS[resolution_id]
    votes_for: list[str] = []
    votes_against: list[str] = []
    abstentions: list[str] = []
    for c in state.countries:
        o = ctx.approved.get(c.id)
        if o is None or o.resolution_vote is None:
            abstentions.append(c.id)  # no vote is an abstention
        elif o.resolution_vote == "for":
            votes_for.append(c.id)
        elif o.resolution_vote == "against":
            votes_against.append(c.id)
        else:
            abstentions.append(c.id)

    # The veto kills the resolution unless it targets the vetoer itself
    # (6.6: permanent members must not be untouchable by sanctions).
    veto_by = next((c for c in votes_against if c in PERMANENT), None)
    adopted = len(votes_for) >= 3 and (veto_by is None or (spec["targeted"] and target == veto_by))

    out: list[Event] = [
        ResolutionDecided(
            round=ctx.round,
            resolution=resolution_id,
            target=target,
            adopted=adopted,
            votes_for=votes_for,
            votes_against=votes_against,
            abstentions=abstentions,
            veto_by=veto_by if not adopted else None,
        )
    ]
    if adopted:
        out.extend(_execute(state, ctx, resolution_id, target))
    return out


def _execute(
    state: GameState, ctx: RoundContext, resolution_id: str, target: str | None
) -> list[Event]:
    """Run the adopted resolution's effects on the state; returns the events."""
    spec = RESOLUTIONS[resolution_id]
    if resolution_id == "sanctions_regime" and target:
        country = state.country(target)
        for city in country.cities:
            city.development = max(0, city.development - 10)
        country.rating_penalty -= 15
        country.stability = max(0, country.stability - 5)
        return [
            ResolutionEffects(
                round=ctx.round,
                resolution=resolution_id,
                target=target,
                rating_delta=-15,
                stability_delta=-5,
            )
        ]
    if resolution_id == "humanitarian" and target:
        country = state.country(target)
        gained = 0
        for other in state.countries:
            if other.id == target:
                continue
            paid = min(100, other.budget)
            other.budget -= paid
            gained += paid
        country.budget += gained
        country.stability = min(100, country.stability + 10)
        return [
            ResolutionEffects(
                round=ctx.round, resolution=resolution_id, target=target, amount=gained
            )
        ]
    if resolution_id == "eco_fund":
        collected = 0
        for c in state.countries:
            paid = c.budget // 10
            c.budget -= paid
            collected += paid
        gained = collected // 10  # +1 ecology per 10$
        state.ecology = min(100, state.ecology + gained)
        return [ResolutionEffects(round=ctx.round, resolution=resolution_id, amount=collected)]
    if resolution_id == "moratorium":
        # The ban lives in the country's record; `budget` refuses bomb and
        # nuclear_tech orders while it lasts, and breaking it is priced.
        for c in state.countries:
            c.moratorium_until = max(c.moratorium_until, ctx.round + spec["duration_rounds"])
        return [ResolutionEffects(round=ctx.round, resolution=resolution_id)]
    if resolution_id == "inspection" and target:
        country = state.country(target)
        country.inspected_until = max(country.inspected_until, ctx.round + 1)
        return [ResolutionEffects(round=ctx.round, resolution=resolution_id, target=target)]
    if resolution_id == "investigation":
        # The striker of the previous round's strike is revealed by the
        # engine's own record; the culprit pays 20 rating points.
        out: list[Event] = []
        for e in ctx.prev_events:
            if e.get("type") != "nuclear_strike":
                continue
            actor = e.get("actor")
            if actor and actor in {c.id for c in state.countries}:
                country = state.country(actor)
                country.rating_penalty -= 20
                out.append(
                    ResolutionEffects(
                        round=ctx.round,
                        resolution=resolution_id,
                        target=actor,
                        rating_delta=-20,
                    )
                )
        return out
    return []
