"""aid: transfer approved aid to recipients (section 12, step 4; decision 14).

Money was already deducted from the sender by ``budget``; here it lands in the
recipient's ``aid_pending`` and becomes spendable in ``end_of_round``. The total
amount of money in the world is preserved.

v2.1 (PLAN_v2.1.md sprint 2): "Аграрный экспорт" — every full 100$ of aid a
country sends earns it rating points (params.traits.agri_rating_bonus), carried
in ``rating_penalty`` so the rating recompute of the same round keeps them.
"""

from __future__ import annotations

from arena.engine.events import AidTransferred, Event
from arena.engine.orders import OrderBook
from arena.engine.state import GameState
from arena.engine.systems.base import BaseSystem, RoundContext, register


@register("aid")
class AidSystem(BaseSystem):
    def apply(self, state: GameState, orders: OrderBook, ctx: RoundContext) -> list[Event]:
        events: list[Event] = []
        t = self.rules.params.traits
        for sender in state.countries:
            for recipient_id, amount in ctx.approved[sender.id].aid.items():
                state.country(recipient_id).aid_pending += amount
                events.append(
                    AidTransferred(
                        round=ctx.round, actor=sender.id, target=recipient_id, amount=amount
                    )
                )
                # "Аграрный экспорт": feeding the world pays in reputation.
                if self.rules.is_v2() and sender.has("agri_export"):
                    steps = amount // 100
                    if steps > 0:
                        sender.rating_penalty += steps * t.agri_rating_bonus
        return events
