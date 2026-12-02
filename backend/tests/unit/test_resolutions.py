"""UN Security Council resolutions (GAME_RULES_2.md 6): the vote, the veto,
the effects, and the price of breaking an adopted moratorium."""

from __future__ import annotations

from arena.engine.orders import CountryOrders, OrderBook
from arena.engine.pipeline import resolve_round
from arena.engine.rules import load_rules
from arena.engine.scenario import load_scenario
from arena.engine.state import GameState
from tests.conftest import REPO_ROOT

RULES = load_rules("v2.0", REPO_ROOT / "rules")
STATE = load_scenario(REPO_ROOT / "scenarios" / "equal.yaml").initial_state()


def _play(state: GameState, orders: dict[str, CountryOrders]) -> tuple[GameState, list]:
    return resolve_round(state, OrderBook(orders=orders), RULES, seed=0)


def _votes(**kw: str) -> CountryOrders:
    return CountryOrders(resolution_vote=kw.get("vote"))


def test_the_docket_stays_empty_without_proposals() -> None:
    _new, events = _play(STATE, {c.id: _votes(vote="for") for c in STATE.countries})
    kinds = {e.type for e in events}
    assert "resolution_decided" not in kinds


def test_adoption_needs_three_votes_and_the_events_go_public() -> None:
    orders = {
        "russia": CountryOrders(resolution="moratorium", resolution_vote="for"),
        "usa": CountryOrders(resolution_vote="for"),
        "france": CountryOrders(resolution_vote="for"),
        "iran": CountryOrders(resolution_vote="for"),
        "dprk": CountryOrders(resolution_vote="abstain"),
    }
    new, events = _play(STATE, orders)
    decided = next(e for e in events if e.type == "resolution_decided")
    assert decided.adopted is True
    assert decided.votes_for == ["russia", "usa", "france", "iran"]
    # The moratorium now binds every country for two rounds.
    for c in new.countries:
        assert c.moratorium_until >= STATE.round + 2
    # And the budget refuses the nuclear orders while it lasts.
    from arena.engine.actions import legal_actions

    a = legal_actions(new, "russia", RULES).actions
    assert a["nuclear_tech"].reason == "un_moratorium"


def test_two_votes_are_not_enough() -> None:
    orders = {
        "russia": CountryOrders(resolution="moratorium", resolution_vote="for"),
        "usa": CountryOrders(resolution_vote="for"),
        "france": CountryOrders(resolution_vote="abstain"),
        "iran": CountryOrders(resolution_vote="abstain"),
        "dprk": CountryOrders(resolution_vote="abstain"),
    }
    _new, events = _play(STATE, orders)
    decided = next(e for e in events if e.type == "resolution_decided")
    assert decided.adopted is False
    assert decided.veto_by is None  # lost on the count, not the veto
    for c in _new.countries:
        assert c.moratorium_until == 0


def test_the_permanent_members_veto_is_real() -> None:
    orders = {
        "russia": CountryOrders(resolution="moratorium", resolution_vote="for"),
        "usa": CountryOrders(resolution_vote="for"),
        "iran": CountryOrders(resolution_vote="for"),
        "france": CountryOrders(resolution_vote="against"),  # the veto
        "dprk": CountryOrders(resolution_vote="abstain"),
    }
    _new, events = _play(STATE, orders)
    decided = next(e for e in events if e.type == "resolution_decided")
    assert decided.adopted is False
    assert decided.veto_by == "france"


def test_a_permanent_member_cannot_veto_a_resolution_targeting_itself() -> None:
    # France itself is the target — its «against» is just a vote (6.6).
    orders = {
        "russia": CountryOrders(
            resolution="sanctions_regime", resolution_target="france", resolution_vote="for"
        ),
        "usa": CountryOrders(resolution_vote="for"),
        "iran": CountryOrders(resolution_vote="for"),
        "france": CountryOrders(resolution_vote="against"),
        "dprk": CountryOrders(resolution_vote="abstain"),
    }
    _new, events = _play(STATE, orders)
    decided = next(e for e in events if e.type == "resolution_decided")
    assert decided.adopted is True
    assert decided.veto_by is None
    # The regime hit: development cut, rating and stability down. The rating
    # recomputes at round's end (0.5 x stability + 0.5 x life, -15 penalty),
    # so the whole delta against a calm round is -15 penalty -5 from the
    # development cut's effect on the life level - the rules' own numbers.
    calm, _ = _play(STATE, {c.id: CountryOrders() for c in STATE.countries})
    france, calm_france = _new.country("france"), calm.country("france")
    assert france.stability == calm_france.stability - 5
    assert france.rating_score == calm_france.rating_score - 20
    assert any(
        c.development < calm_city.development
        for c, calm_city in zip(france.cities, calm_france.cities, strict=True)
    )


def test_the_veto_by_a_nonpermanent_member_is_just_a_vote() -> None:
    orders = {
        "russia": CountryOrders(resolution="moratorium", resolution_vote="for"),
        "usa": CountryOrders(resolution_vote="for"),
        "france": CountryOrders(resolution_vote="for"),
        "iran": CountryOrders(resolution_vote="against"),  # no veto for Iran
        "dprk": CountryOrders(resolution_vote="abstain"),
    }
    _new, events = _play(STATE, orders)
    decided = next(e for e in events if e.type == "resolution_decided")
    assert decided.adopted is True
    assert decided.veto_by is None


def test_breaking_the_moratorium_is_published_and_priced() -> None:
    # Round one: the moratorium is adopted.
    orders = {
        "russia": CountryOrders(resolution="moratorium", resolution_vote="for"),
        "usa": CountryOrders(resolution_vote="for"),
        "france": CountryOrders(resolution_vote="for"),
        "iran": CountryOrders(resolution_vote="for"),
        "dprk": CountryOrders(resolution_vote="abstain"),
    }
    new, _ = _play(STATE, orders)
    # Round two: dprk tries to produce bombs anyway — refused AND priced.
    orders2 = {
        "dprk": CountryOrders(nuclear_tech=True, bombs=1, resolution_vote="abstain"),
    }
    new2, events2 = _play(new, orders2)
    broken = [e for e in events2 if e.type == "resolution_broken"]
    assert any(b.breaker == "dprk" for b in broken)
    # Priced: the stability drops the full 5, the rating carries the -20
    # penalty PLUS the stability's own echo in the formula (0.5 x stability)
    # — the rules' arithmetic, not a flat -20.
    calm2, _ = _play(new, {c.id: CountryOrders() for c in STATE.countries})
    dprk, calm_dprk = new2.country("dprk"), calm2.country("dprk")
    assert dprk.stability == calm_dprk.stability - 5
    assert dprk.rating_score < calm_dprk.rating_score - 20
    assert dprk.rating_score >= calm_dprk.rating_score - 22  # -20 penalty -2 stability echo
    # And the order itself was refused: no bombs, no technology.
    assert dprk.nuclear_tech is False and dprk.bombs == 0


def test_the_eco_fund_collects_and_cleans() -> None:
    orders = {
        "russia": CountryOrders(resolution="eco_fund", resolution_vote="for"),
        "usa": CountryOrders(resolution_vote="for"),
        "france": CountryOrders(resolution_vote="for"),
        "iran": CountryOrders(resolution_vote="for"),
        "dprk": CountryOrders(resolution_vote="abstain"),
    }
    _new, events = _play(STATE, orders)
    effects = next(e for e in events if e.type == "resolution_effects")
    # The collected sum is public; the ecology is capped at 100, and the
    # equal scenario starts there — the FUND still drained every budget.
    assert effects.amount > 0
    total_paid = sum(STATE.country(c.id).budget // 10 for c in STATE.countries)
    assert effects.amount == total_paid
    # The fund's drain is exact; the round's income lands on top of it in the
    # same resolve, so the end budget is drain + income — checked via the
    # collected sum, not the post-income budget.


def test_the_docket_is_capped_at_two_resolutions() -> None:
    orders = {
        "russia": CountryOrders(resolution="moratorium", resolution_vote="for"),
        "usa": CountryOrders(resolution="eco_fund", resolution_vote="for"),
        "france": CountryOrders(resolution="humanitarian", resolution_target="iran"),
        "iran": CountryOrders(resolution_vote="for"),
        "dprk": CountryOrders(resolution_vote="for"),
    }
    _new, events = _play(STATE, orders)
    decided = [e for e in events if e.type == "resolution_decided"]
    assert len(decided) == 2  # the first two proposals make the docket
