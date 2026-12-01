"""events: the world event deck (GAME_RULES_2.md 8, v2.1 sprint 1).

The card is already picked — ``resolve_round`` put it into ``ctx.event_card``;
this system publishes the reveal and applies the card's *direct* effects:
stability shocks, budget moves, the disaster's hit city, the leak's headline.
Cards that redirect existing mechanics instead (the pool, the eco gain, the
program prices, the docket) touch nothing here — ``capital``, ``develop``,
``budget`` and ``resolutions`` read ``ctx.event_card`` themselves, each in its
own place of the pipeline.

Every delta is public news (``EventCardEffect``): the whole room read the same
card, so its numbers are common knowledge. The «Сырьевая зависимость» trait
doubles Russia's crisis and oil-shock deltas — the first reserved trait of v2.0
gets its engine.

Runs between ``sanctions`` and ``climate``: the shocks land before the stability
system recomputes (same pattern as the climate thresholds), the random effects
draw from their own stream, so replays and golden tests stay exact.
"""

from __future__ import annotations

from arena.engine.event_cards import EFFECTS_STREAM
from arena.engine.events import Event, EventCardEffect, EventCardRevealed, EventEffectKind
from arena.engine.orders import OrderBook
from arena.engine.state import Country, GameState
from arena.engine.systems.base import BaseSystem, RoundContext, register

#: Cards whose deltas «Сырьевая зависимость» doubles (GAME_RULES_2.md 9).
RAW_DEPENDENCY_CARDS = frozenset({"financial_crisis", "oil_shock"})


@register("events")
class EventsSystem(BaseSystem):
    def apply(self, state: GameState, orders: OrderBook, ctx: RoundContext) -> list[Event]:
        card = ctx.event_card
        if card is None:
            return []  # rules without the deck: the system is inert
        p = self.rules.params.events
        assert p is not None  # a card implies the deck: the loader keeps them together
        events: list[Event] = [
            EventCardRevealed(
                round=ctx.round,
                card_id=card.id,
                emoji=card.emoji,
                title=card.title,
                replaced=ctx.event_replaced,
            )
        ]
        match card.id:
            case "financial_crisis":
                events.extend(self._shock_all(state, ctx, card.id, p.crisis_stability))
            case "oil_shock":
                for country in state.countries:
                    delta = (
                        p.oil_beneficiary_bonus
                        if country.id in p.oil_beneficiaries
                        else p.oil_others_penalty
                    )
                    delta = self._raw_dependency(country, card.id, delta)
                    country.budget = max(0, country.budget + delta)
                    events.append(self._effect(ctx, card.id, "budget", country.id, delta=delta))
            case "pandemic":
                events.extend(self._shock_all(state, ctx, card.id, p.pandemic_stability))
            case "natural_disaster":
                events.extend(self._disaster(state, ctx, card.id))
            case "documents_leak":
                rng = ctx.rng.for_system(EFFECTS_STREAM)
                # Sorted by id: the same seed always exposes the same country.
                victim = sorted(state.countries, key=lambda c: c.id)[
                    int(rng.integers(len(state.countries)))
                ]
                arsenal = victim.bombs + victim.bombs_pending
                events.append(self._effect(ctx, card.id, "arsenal", victim.id, delta=arsenal))
            case "protest_wave":
                # The least stable country; a tie goes to the first id in
                # alphabetical order — deterministic, and the news say who.
                victim = min(sorted(state.countries, key=lambda c: c.id), key=lambda c: c.stability)
                delta = self._raw_dependency(victim, card.id, p.protest_stability)
                victim.stability = max(0, victim.stability + delta)
                events.append(self._effect(ctx, card.id, "stability", victim.id, delta=delta))
            case "olympic_games":
                # The most stable country earns rating points; the rating system
                # carries ``rating_penalty`` into its recompute and prints the
                # new letter itself.
                winner = max(sorted(state.countries, key=lambda c: c.id), key=lambda c: c.stability)
                winner.rating_penalty += p.olympic_rating_bonus
                events.append(
                    self._effect(ctx, card.id, "rating", winner.id, delta=p.olympic_rating_bonus)
                )
            case "climate_summit":
                for country in state.countries:
                    programs = ctx.approved[country.id].eco_programs
                    if programs <= 0:
                        continue
                    delta = p.eco_summit_stability * programs
                    country.stability = max(0, min(100, country.stability + delta))
                    events.append(self._effect(ctx, card.id, "stability", country.id, delta=delta))
            case _:
                pass  # investment_boom, energy_breakthrough, summit_un,
                # science_conference: their readers live in other systems
        return events

    # --- helpers --------------------------------------------------------------

    def _effect(
        self,
        ctx: RoundContext,
        card_id: str,
        effect: EventEffectKind,
        target: str,
        *,
        delta: int = 0,
        amount: int = 0,
    ) -> EventCardEffect:
        return EventCardEffect(
            round=ctx.round,
            card_id=card_id,
            effect=effect,
            target=target,
            delta=delta,
            amount=amount,
        )

    def _raw_dependency(self, country: Country, card_id: str, delta: int) -> int:
        """«Сырьевая зависимость»: crisis and oil-shock deltas hit double."""
        if card_id in RAW_DEPENDENCY_CARDS and self.rules.is_v2() and country.has("raw_dependency"):
            return delta * self.rules.params.traits.raw_dependency_multiplier
        return delta

    def _shock_all(
        self, state: GameState, ctx: RoundContext, card_id: str, base: int
    ) -> list[Event]:
        out: list[Event] = []
        for country in state.countries:
            delta = self._raw_dependency(country, card_id, base)
            country.stability = max(0, min(100, country.stability + delta))
            out.append(self._effect(ctx, card_id, "stability", country.id, delta=delta))
        return out

    def _disaster(self, state: GameState, ctx: RoundContext, card_id: str) -> list[Event]:
        p = self.rules.params.events
        assert p is not None
        rng = ctx.rng.for_system(EFFECTS_STREAM)
        # Uniform over every alive city on the map: «случайный город случайной
        # страны» — one draw, the same for every replay of the seed.
        alive = [(c, city) for c in state.countries for city in c.alive_cities]
        if not alive:
            return []
        owner, city = alive[int(rng.integers(len(alive)))]
        city.development = max(0, city.development - p.disaster_development_loss)
        events: list[Event] = [
            self._effect(ctx, card_id, "development", city.id, delta=-p.disaster_development_loss)
        ]
        # The room helps: every ``step`` dollars of aid approved for the victim
        # this round buys one ``aid_stability`` of stability, in the same round
        # (the money itself still travels by the aid rules).
        helped = sum(approved.aid.get(owner.id, 0) for approved in ctx.approved.values())
        bonus = (helped // p.disaster_aid_step) * p.disaster_aid_stability
        if bonus > 0:
            owner.stability = max(0, min(100, owner.stability + bonus))
            events.append(
                self._effect(ctx, card_id, "aid_stability", owner.id, delta=bonus, amount=helped)
            )
        return events
