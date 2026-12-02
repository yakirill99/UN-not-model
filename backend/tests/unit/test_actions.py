"""ActionSpace and structural validation."""

from arena.engine.actions import legal_actions, validate
from arena.engine.orders import CountryOrders
from arena.engine.rules import RuleSet, load_rules
from arena.engine.scenario import load_scenario
from arena.engine.state import GameState
from tests.conftest import REPO_ROOT


def _setup() -> tuple[GameState, RuleSet]:
    rules = load_rules("v1.0", REPO_ROOT / "rules")
    state = load_scenario(REPO_ROOT / "scenarios" / "equal.yaml").initial_state()
    return state, rules


def test_space_lists_every_action_from_rules() -> None:
    state, rules = _setup()
    space = legal_actions(state, "russia", rules)
    assert set(space.actions) == set(rules.actions)
    assert all(o.ui.title for o in space.actions.values())
    assert space.budget == 1000


def test_targets_and_availability_at_start() -> None:
    state, rules = _setup()
    a = legal_actions(state, "russia", rules).actions
    assert a["invest"].targets == ["moscow", "spb", "ekaterinburg", "rostov"]
    assert a["shield"].targets == a["invest"].targets
    assert a["strike"].available is False and a["strike"].reason == "no_bombs"
    assert "moscow" not in (a["strike"].targets or [])
    assert a["sanction"].targets == ["usa", "france", "iran", "dprk"]
    assert not a["bomb"].available and a["bomb"].reason == "requires_nuclear_tech"
    assert a["nuclear_tech"].available


def test_availability_follows_state() -> None:
    state, rules = _setup()
    r = state.country("russia")
    r.nuclear_tech, r.bombs, r.budget = True, 2, 100
    r.city("moscow").shield = True
    state.find_city("paris")[1].destroyed = True
    a = legal_actions(state, "russia", rules).actions
    assert a["nuclear_tech"].reason == "already_owned"
    assert a["strike"].available and a["strike"].max_count == 2
    assert "paris" not in (a["strike"].targets or [])
    assert a["shield"].targets == ["spb", "ekaterinburg", "rostov"]
    assert a["eco_program"].reason == "insufficient_budget"
    assert a["bomb"].reason == "insufficient_budget"


def test_validate_accepts_a_sane_order() -> None:
    state, rules = _setup()
    space = legal_actions(state, "russia", rules)
    assert (
        validate(CountryOrders(invest=["moscow", "spb"], eco_programs=1, aid={"usa": 100}), space)
        == []
    )


def test_validate_reports_every_problem() -> None:
    state, rules = _setup()
    state.country("russia").nuclear_tech = True
    state.country("russia").bombs = 1
    space = legal_actions(state, "russia", rules)
    o = CountryOrders(
        invest=["paris"],
        strikes=["paris", "paris"],
        shields=["moscow", "moscow"],
        sanctions=["russia"],
        aid={"usa": 0 + 1, "mars": 5},
        nuclear_tech=True,
        bombs=4,
        eco_programs=10,
    )
    reasons = {(e.action, e.target, e.reason) for e in validate(o, space)}
    assert ("invest", "paris", "invalid_target") in reasons
    assert ("strike", "paris", "limit_exceeded") in reasons
    assert ("shield", "moscow", "limit_exceeded") in reasons
    assert ("sanction", "russia", "invalid_target") in reasons
    assert ("aid", "mars", "invalid_target") in reasons
    assert ("nuclear_tech", None, "already_owned") in reasons
    assert ("bomb", None, "limit_exceeded") in reasons
    assert ("*", None, "over_budget") in reasons


def test_space_is_serialisable_for_frontend_and_llm() -> None:
    state, rules = _setup()
    space = legal_actions(state, "russia", rules)
    schema = space.model_json_schema()
    assert "ActionOption" in schema["$defs"]
    assert space.model_validate_json(space.model_dump_json()) == space


def test_last_round_lifts_the_bomb_cap_only_when_enabled() -> None:
    """Feedback #10: the host may lift the 3-bomb cap in the final round."""
    state, rules = _setup()
    r = state.country("russia")
    r.nuclear_tech, r.bombs = True, 9

    # Default rules: the cap stays in force until the last round of the game...
    a = legal_actions(state, "russia", rules).actions
    assert a["bomb"].max_count == 3
    state.round = rules.params.rounds
    a = legal_actions(state, "russia", rules).actions
    assert a["bomb"].max_count == 3  # ...because the override is off by default

    rules.params.last_round.unlimited_bombs = True
    a = legal_actions(state, "russia", rules).actions
    assert a["bomb"].max_count is None  # «арсенал без лимита» in the final round

    # An earlier round keeps the cap even with the override on.
    state.round = rules.params.rounds - 1
    a = legal_actions(state, "russia", rules).actions
    assert a["bomb"].max_count == 3


def test_tech_from_round_gate() -> None:
    """The host's option at game start: nuclear tech opens with round 1/2/3."""
    state, rules = _setup()
    rules = rules.model_copy(deep=True)
    rules.params.tech_from_round = 3

    state.round = 1
    a = legal_actions(state, "russia", rules).actions
    assert not a["nuclear_tech"].available and a["nuclear_tech"].reason == "tech_not_yet"
    # The budget rejects the same order with the same reason.
    from arena.engine.orders import OrderBook
    from arena.engine.pipeline import resolve_round

    _new, events = resolve_round(
        state, OrderBook(orders={"russia": CountryOrders(nuclear_tech=True)}), rules, 0
    )
    rejected = next(e for e in events if e.type == "order_rejected")
    assert rejected.reason == "tech_not_yet"

    state.round = 2
    a = legal_actions(state, "russia", rules).actions
    assert not a["nuclear_tech"].available and a["nuclear_tech"].reason == "tech_not_yet"

    state.round = 3
    a = legal_actions(state, "russia", rules).actions
    assert a["nuclear_tech"].available

    # Default rules open the tech with round one — nothing changes for v1 games.
    state.round = 1
    a = legal_actions(state, "russia", _setup()[1]).actions
    assert a["nuclear_tech"].available


def test_invest_carries_gain_tiers_in_v2_only() -> None:
    """The playtest «не заметно, чтобы оно регало»: the tiers ride with the
    option so the form can print the gain a given city earns right now."""
    state, rules = _setup()  # v1.0: flat gain, no tiers
    assert legal_actions(state, "russia", rules).actions["invest"].gain_tiers is None

    v2 = load_rules("v2.0", REPO_ROOT / "rules")
    tiers = legal_actions(state, "russia", v2).actions["invest"].gain_tiers
    assert tiers is not None and len(tiers) == 3
    # Laggards first: below 100 % the gain is 15, the open tier above 150 gives 5.
    assert (tiers[0].up_to, tiers[0].gain) == (100, 15)
    assert tiers[-1].up_to is None and tiers[-1].gain == 5
