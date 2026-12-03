"""v2.1 engine invariants that must hold for any state, any seed (rules 2.1).

The v1 property tests (``test_invariants.py``) cover the shared core: bounds,
money, arsenals, shields. These tests pin the v2 contracts from GAME_RULES_2.md:

* stability stays in 0..100; a power change is counted once per collapse and
  resets stability to the transition value (§4);
* the investment rating always lands in a letter with its pool weight (§5);
* the capital pool follows the planet: no ecology — no private money, and the
  jitter never lets the payouts exceed the pool (§5, §7);
* the standings score is exactly the public formula of §16:
  итоговый счёт = средний УЖ + 0.2 x устойчивость - 10 x смены власти;
* the whole round is reproducible: the same seed resolves to the same world.
"""

from __future__ import annotations

from hypothesis import given, settings
from hypothesis import strategies as st

from arena.engine.events import PowerChanged, PrivateInvestmentsCredited
from arena.engine.pipeline import resolve_round
from arena.engine.state import GameState, score_of
from tests.property.strategies_v21 import RULES_V21, states_with_orders_v21

FAST = settings(max_examples=60, deadline=None)


def _resolve(case: tuple[GameState, object], seed: int):
    state, orders = case
    return resolve_round(state, orders, RULES_V21, seed)  # type: ignore[arg-type]


@FAST
@given(states_with_orders_v21(), st.integers(0, 2**31))
def test_v21_state_stays_valid_and_bounded(case, seed: int) -> None:
    new, events = _resolve(case, seed)
    GameState.model_validate(new.model_dump())
    assert new.round == case[0].round + 1
    assert RULES_V21.params.ecology.min <= new.ecology <= RULES_V21.params.ecology.max
    for c in new.countries:
        assert 0 <= c.stability <= 100, "stability is a 0-100 gauge (GAME_RULES_2.md 4)"
        assert c.powers_lost >= 0
        assert c.rating in "ABCDE" and c.rating_weight >= 1
        assert c.budget >= 0
    assert all(e.round == case[0].round for e in events)


@FAST
@given(states_with_orders_v21(), st.integers(0, 2**31))
def test_v21_power_change_is_counted_and_resets_stability(case, seed: int) -> None:
    state, _ = case
    new, events = _resolve(case, seed)
    changes = [e for e in events if isinstance(e, PowerChanged)]
    for c, old in zip(new.countries, state.countries, strict=True):
        assert c.powers_lost >= old.powers_lost, "power changes are never forgotten (16)"
        collapsed = c.powers_lost > old.powers_lost
        assert collapsed == any(e.target == c.id for e in changes)
        if collapsed:
            # §4: the new government restarts from the transition value. The
            # reset is a floor, not a lock: later steps of the same round (the
            # charisma award, GAME_RULES_2.md 13) may still add on top.
            assert c.stability >= RULES_V21.params.stability.transition_stability
    for e in changes:
        assert e.stability_reset == RULES_V21.params.stability.transition_stability
        # The budget side of the collapse (halving, GAME_RULES_2.md 4) is
        # pinned precisely by tests/unit/test_rules_v2.py::test_power_change;
        # here other systems may legitimately move money around the reset.


@FAST
@given(states_with_orders_v21(), st.integers(0, 2**31))
def test_v21_capital_follows_the_planet_and_never_overpays(case, seed: int) -> None:
    state, _ = case
    _new, events = _resolve(case, seed)
    invested = [e for e in events if isinstance(e, PrivateInvestmentsCredited)]
    if state.ecology == 0:
        # §7: ecological collapse — private capital disappears for everyone.
        assert invested == [], "a dead planet pays no private money"
    for e in invested:
        assert e.amount >= 0
        assert e.pool >= 0
        # §5: jitter is +-10 % of a share of the pool, so no single payout
        # can reach the whole pool, and the round never pays out more than
        # the pool plus rounding.
        assert e.amount <= e.pool + 1
    total = sum(e.amount for e in invested)
    assert total <= sum(e.pool for e in invested) + len(invested) + 1


@FAST
@given(states_with_orders_v21(), st.integers(0, 2**31))
def test_v21_score_is_the_public_formula(case, seed: int) -> None:
    new, _ = _resolve(case, seed)
    for c in new.countries:
        score = score_of(c, 2)
        assert score == c.average_life_level + 20 * c.stability - 1000 * c.powers_lost
        # GAME_RULES_2.md 16, in the units the players see: the life level is
        # 1/100 of a percent, so /100 turns it into points.
        public = c.average_life_level / 100 + 0.2 * c.stability - 10 * c.powers_lost
        assert abs(score / 100 - public) < 1e-6


@FAST
@given(states_with_orders_v21(), st.integers(0, 2**31))
def test_v21_round_is_reproducible(case, seed: int) -> None:
    new1, events1 = _resolve(case, seed)
    new2, events2 = _resolve(case, seed)
    assert new1.model_dump() == new2.model_dump()
    assert [e.model_dump() for e in events1] == [e.model_dump() for e in events2]
