"""Hypothesis strategies for v2.1 states: the v2 country fields get perturbed too.

The v1 strategies (``tests/property/strategies.py``) leave stability, ratings,
moratoriums and sanction sets at their defaults, so the v2 systems run on a
narrow slice of the state space. These strategies perturb the v2 fields the
same way the v1 ones perturb budgets and arsenals: wide integer ranges with
valid bounds, plus a sprinkle of edge values (0 and 100 stability, an active
moratorium, a country under sanctions).
"""

from __future__ import annotations

from hypothesis import strategies as st

from arena.engine.orders import CountryOrders, HostInput, OrderBook
from arena.engine.rules import RuleSet, load_rules
from arena.engine.scenario import load_scenario
from arena.engine.state import GameState
from tests.conftest import REPO_ROOT

RULES_V21: RuleSet = load_rules("v2.1", REPO_ROOT / "rules")
BASE_V21: GameState = load_scenario(REPO_ROOT / "scenarios" / "equal.yaml").initial_state()
COUNTRY_IDS = [c.id for c in BASE_V21.countries]
# The rating bands of GAME_RULES_2.md 5: letter -> weight in the capital pool.
RATING_WEIGHTS = {"A": 5, "B": 4, "C": 3, "D": 2, "E": 1}


@st.composite
def game_states_v21(draw: st.DrawFn) -> GameState:
    s = BASE_V21.model_copy(deep=True)
    s.round = draw(st.integers(1, RULES_V21.params.rounds))
    s.ecology = draw(st.integers(RULES_V21.params.ecology.min, RULES_V21.params.ecology.max))
    for c in s.countries:
        others = [i for i in COUNTRY_IDS if i != c.id]
        c.budget = draw(st.integers(0, 3000))
        c.nuclear_tech = draw(st.booleans())
        c.bombs = draw(st.integers(0, 4)) if c.nuclear_tech else 0
        c.bombs_pending = draw(st.integers(0, 3)) if c.nuclear_tech else 0
        c.laugh = draw(st.sampled_from([0, 20, 40]))
        c.aid_pending = draw(st.integers(0, 500))
        # v2 fields (GAME_RULES_2.md 4-6): stability, power changes, the
        # investment rating, an active moratorium, sanction senders.
        c.stability = draw(st.integers(0, 100))
        c.powers_lost = draw(st.integers(0, 2))
        c.rating = draw(st.sampled_from(sorted(RATING_WEIGHTS)))
        c.rating_weight = RATING_WEIGHTS[c.rating]
        c.rating_score = draw(st.integers(0, 100))
        c.moratorium_until = draw(st.integers(0, s.round + 2))
        c.sanctioned_by = draw(st.lists(st.sampled_from(others), max_size=3, unique=True))
        for city in c.cities:
            city.destroyed = draw(st.booleans()) if draw(st.integers(0, 9)) == 0 else False
            city.development = 0 if city.destroyed else draw(st.integers(0, 250))
            city.shield = False if city.destroyed else draw(st.booleans())
    return s


@st.composite
def states_with_orders_v21(draw: st.DrawFn) -> tuple[GameState, OrderBook]:
    """Orders are not the focus here — minimal legal ones, so the pipeline
    reaches the v2 systems (stability, rating, capital, climate) every time."""
    state = draw(game_states_v21())
    orders = OrderBook(
        orders={
            c.id: CountryOrders()  # everything at its default: no orders
            for c in state.countries
        },
        host=HostInput(laugh_winner=draw(st.sampled_from([None, *COUNTRY_IDS]))),
    )
    return state, orders
