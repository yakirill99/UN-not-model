"""develop: city investments and ecological programs (GAME_RULES.md section 12, step 6).

Numbers come from ``actions.invest.effect.development`` and
``actions.eco_program.effect.ecology``; ``clamp`` bounds the result afterwards.

v2 (``params.invest_returns``): diminishing returns — while a city is below the
tier's ``up_to`` the tier's ``gain`` applies, so helping laggards beats pumping
one leader (GAME_RULES_2.md 13). ``None`` keeps the flat v1 effect.
"""

from __future__ import annotations

from arena.engine.events import CityInvested, EcologyChanged, Event
from arena.engine.orders import OrderBook
from arena.engine.rules import InvestReturn
from arena.engine.state import Country, GameState
from arena.engine.systems.base import BaseSystem, RoundContext, register


@register("develop")
class DevelopSystem(BaseSystem):
    def _gain(self, development: int, country: Country | None = None) -> int:
        """The investment gain for a city at ``development`` percent.

        v2.1 (PLAN_v2.1.md спринт 2): «Молодая экономика» — the country's
        investments earn extra while the city is below the 100 % tier: a young
        market grows faster from the same money. The bonus rides on the FIRST
        tier only (the plan's «инвестиция в город +18 до 100 %»): at 100 % the
        market is mature, the regular tiers apply.
        """
        tiers = self.rules.params.invest_returns
        base = self.rules.effect("invest", "development") if tiers is None else 0
        tier: InvestReturn | None = None
        for t in tiers or []:
            tier = t
            if t.up_to is None or development < t.up_to:
                break
        gain = tier.gain if tier is not None else base
        first_tier = tiers[0] if tiers else None
        if (
            country is not None
            and self.rules.is_v2()
            and country.has("young_economy")
            and first_tier is not None
            and first_tier.up_to is not None
            and development < first_tier.up_to
        ):
            gain += self.rules.params.traits.young_economy_bonus
        return gain

    def apply(self, state: GameState, orders: OrderBook, ctx: RoundContext) -> list[Event]:
        events: list[Event] = []
        eco_gain = self.rules.effect("eco_program", "ecology")
        # v2.1 (GAME_RULES_2.md 8): «Прорыв в энергетике» — eco programs gain
        # more this round. The card rides in ``ctx``: develop runs before the
        # events system, and the pick happened once at ``resolve_round``.
        if ctx.event_card is not None and ctx.event_card.id == "energy_breakthrough":
            p = self.rules.params.events
            assert p is not None  # a card implies the deck: the loader keeps them together
            eco_gain = p.energy_eco_bonus
        for country in state.countries:
            approved = ctx.approved[country.id]
            for city_id in approved.invest:
                city = country.city(city_id)
                before = city.development
                city.development += self._gain(before, country)
                events.append(
                    CityInvested(
                        round=ctx.round,
                        actor=country.id,
                        target=city_id,
                        development_before=before,
                        development_after=city.development,
                    )
                )
            for _ in range(approved.eco_programs):
                state.ecology += eco_gain
                events.append(
                    EcologyChanged(
                        round=ctx.round,
                        actor=country.id,
                        cause="eco_program",
                        delta=eco_gain,
                        ecology_after=state.ecology,
                    )
                )
        return events
