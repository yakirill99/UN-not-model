"""capital: the world pool of private capital (GAME_RULES_2.md 5, section 15 step 15).

    Пул = base x экология / 100
    Доля = Пул x вес страны / Сумма весов x (1 ± колебания)

The pool breathes with the planet's health: when ecology collapses, private
capital vanishes for everyone. The share follows the investment rating set by
``rating`` earlier in the pipeline. Market noise (±jitter %) is drawn from this
system's own RNG stream, so replays and golden tests stay exact.

Runs right after ``income``; the money lands in the budget with a private event —
only the recipient sees its amount, like every other budget line.
"""

from __future__ import annotations

from arena.engine.events import Event, PrivateInvestmentsCredited
from arena.engine.orders import OrderBook
from arena.engine.state import GameState
from arena.engine.systems.base import BaseSystem, RoundContext, register


@register("capital")
class CapitalSystem(BaseSystem):
    def apply(self, state: GameState, orders: OrderBook, ctx: RoundContext) -> list[Event]:
        p = self.rules.params.private_pool
        pool = p.base * state.ecology // 100 if state.ecology > 0 else 0
        # v2.1 (GAME_RULES_2.md 8): the round's card moves the pool — the crisis
        # dries it up («Пул частного капитала в этом раунде равен 0»), the boom
        # doubles it. No private capital, no news lines, as in a collapse.
        if ctx.event_card is not None:
            card = ctx.event_card.id
            if card == "financial_crisis":
                return []
            if card == "investment_boom":
                pool *= 2
        if pool <= 0:
            return []  # collapse: no private capital, no news line
        total_weight = sum(c.rating_weight for c in state.countries)
        if total_weight <= 0:
            return []
        events: list[Event] = []
        rng = self.rng(ctx)
        # Sorted by id: the same seed always draws the same jitter for the same country.
        for country in sorted(state.countries, key=lambda c: c.id):
            # v2 traits (GAME_RULES_2.md 9): «Финансовый центр» — the financial
            # market earns one extra weight unit in the pool. v2.1 block
            # profiles: «Малый рынок» and «Зависимость от цен» pull the weight
            # down (1 unit stays the floor — the pool never skips a country).
            weight = country.rating_weight
            if self.rules.is_v2():
                t = self.rules.params.traits
                if country.has("financial_center"):
                    weight += 1
                if country.has("small_market"):
                    weight += t.small_market_weight
                if country.has("price_dependence"):
                    weight += t.price_dependence_weight
                weight = max(1, weight)
            share = pool * weight / total_weight
            jitter = 1.0 + float(rng.uniform(-p.jitter_percent, p.jitter_percent)) / 100
            amount = round(share * jitter)
            if amount <= 0:
                continue
            country.budget += amount
            events.append(
                PrivateInvestmentsCredited(
                    round=ctx.round,
                    actor=country.id,
                    amount=amount,
                    pool=pool,
                    budget_after=country.budget,
                )
            )
        return events
