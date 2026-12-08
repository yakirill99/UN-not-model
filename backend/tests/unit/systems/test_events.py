"""The world events deck: pick, effects, the host's veto (GAME_RULES_2.md 8, v2.1 sprint 1).

The pick is a pure function of (deck, seed, round, replaced) — every test here
grounds a card on a seed found by ``seed_for`` and asserts the engine applies
exactly that card. The worked numbers follow GAME_RULES_2.md 8: oil +150/-100
(Russia's «Сырьевая зависимость» doubles them), the crisis dries the pool, the
boom doubles it, the eco breakthrough gives 45 instead of 30.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from pydantic import ValidationError

from arena.engine.event_cards import pick_event_card
from arena.engine.events import (
    AnyEvent,
    EventCardEffect,
    EventCardRevealed,
    PrivateInvestmentsCredited,
    RatingUpdated,
    ResolutionDecided,
)
from arena.engine.orders import CountryOrders, HostInput, OrderBook
from arena.engine.pipeline import resolve_round
from arena.engine.rules import EVENT_CARD_IDS, EventCard, EventsParams, RuleSet, load_rules
from arena.engine.scenario import load_scenario
from arena.engine.state import GameState

REPO = Path(__file__).resolve().parents[4]
RULES_DIR = REPO / "rules"

V21 = load_rules("v2.1", RULES_DIR)
V20 = load_rules("v2.0", RULES_DIR)


def seed_for(card_id: str, round_no: int = 1, replaced: bool = False, start: int = 0) -> int:
    """A seed whose round-one card is ``card_id`` — the tests stay readable."""
    for seed in range(start, 10000):
        card = pick_event_card(V21, seed, round_no, replaced=replaced)
        if card is not None and card.id == card_id:
            return seed
    raise AssertionError(f"no seed draws {card_id}")


def run(
    state: GameState,
    seed: int,
    orders: dict[str, CountryOrders] | None = None,
    replaced: bool = False,
    rules: RuleSet = V21,
) -> tuple[GameState, list[AnyEvent]]:
    book = OrderBook(orders=orders or {}, host=HostInput(event_replaced=replaced))
    return resolve_round(state, book, rules, seed)


def effects_of(events: list[AnyEvent], card_id: str | None = None) -> list[EventCardEffect]:
    out = [e for e in events if isinstance(e, EventCardEffect)]
    if card_id is not None:
        out = [e for e in out if e.card_id == card_id]
    return out


def revealed_of(events: list[AnyEvent]) -> EventCardRevealed:
    return next(e for e in events if isinstance(e, EventCardRevealed))


@pytest.fixture
def state() -> GameState:
    return load_scenario(REPO / "scenarios" / "equal.yaml").initial_state()


# --- the pick -----------------------------------------------------------------


def test_pick_is_deterministic() -> None:
    a = pick_event_card(V21, 7, 3)
    b = pick_event_card(V21, 7, 3)
    assert a == b and a is not None and a.title


def test_all_twelve_cards_drop() -> None:
    """The deck criterion: over 1000 draws every card comes up."""
    seen = {
        pick_event_card(V21, seed, round_no).id  # type: ignore[union-attr]
        for seed in range(500)
        for round_no in (1, 2)
    }
    assert seen == set(EVENT_CARD_IDS) and len(seen) == 12


def test_replacement_re_draws_from_its_own_stream() -> None:
    seed = next(
        s
        for s in range(1000)
        if pick_event_card(V21, s, 1, replaced=True) != pick_event_card(V21, s, 1)
    )
    assert pick_event_card(V21, seed, 1, replaced=True) == pick_event_card(
        V21, seed, 1, replaced=True
    )


def test_chosen_card_overrides_both_streams() -> None:
    """Репорт 2026-12-08 (п.6): «Событие вручную» — любая карта из колоды,
    поверх и базового розыгрыша, и «Другого события»."""
    base = pick_event_card(V21, 7, 3)
    chosen = pick_event_card(V21, 7, 3, chosen="pandemic")
    assert chosen is not None and chosen.id == "pandemic"
    # the pick would not have landed there by itself for this (seed, round)
    if base is not None and base.id != "pandemic":
        assert chosen != base
    # even a replaced draw loses to the manual choice
    assert pick_event_card(V21, 7, 3, replaced=True, chosen="pandemic") == chosen
    with pytest.raises(ValueError, match="not in the deck"):
        pick_event_card(V21, 7, 3, chosen="no_such_card")


def test_rules_without_deck_have_no_card() -> None:
    assert pick_event_card(V20, 1, 1) is None
    state = load_scenario(REPO / "scenarios" / "equal.yaml").initial_state()
    _, events = run(state, 1, rules=V20)
    assert not [e for e in events if isinstance(e, (EventCardRevealed, EventCardEffect))]


# --- the journal --------------------------------------------------------------


def test_reveal_is_public_and_carries_the_card(state: GameState) -> None:
    seed = seed_for("oil_shock")
    _, events = run(state, seed)
    reveal = revealed_of(events)
    assert (reveal.card_id, reveal.emoji, reveal.title, reveal.replaced) == (
        "oil_shock",
        "🛢️",
        "Нефтяной шок",
        False,
    )


def test_replacement_is_recorded_in_the_journal(state: GameState) -> None:
    seed = seed_for("documents_leak", replaced=True)
    _, events = run(state, seed, replaced=True)
    reveal = revealed_of(events)
    assert reveal.card_id == "documents_leak" and reveal.replaced is True


# --- card effects -------------------------------------------------------------


def test_oil_shock_moves_budgets_and_raw_dependency_doubles(state: GameState) -> None:
    seed = seed_for("oil_shock")
    s21, events = run(state, seed)
    s20, _ = run(state, seed, rules=V20)
    by_target = {e.target: e.delta for e in effects_of(events, "oil_shock") if e.effect == "budget"}
    # «Сырьевая зависимость»: Russia's delta is doubled (+150 → +300).
    assert by_target == {"russia": 300, "iran": 150, "usa": -100, "france": -100, "dprk": -100}
    # Same orders, same seed, no card: the oil delta is the only difference —
    # income and the pool (same jitter stream) cancel out.
    for cid, delta in by_target.items():
        assert s21.country(cid).budget - s20.country(cid).budget == delta


def test_financial_crisis_dries_the_pool_and_shocks_stability(state: GameState) -> None:
    seed = seed_for("financial_crisis")
    s21, events = run(state, seed)
    credited = [e for e in events if isinstance(e, PrivateInvestmentsCredited)]
    assert credited == []  # «Пул частного капитала в этом раунде равен 0»
    deltas = {e.target: e.delta for e in effects_of(events, "financial_crisis")}
    assert deltas == {"russia": -10, "usa": -5, "france": -5, "iran": -5, "dprk": -5}
    # Same orders, same seed, no card (v2.0): the crisis is the only difference.
    s20, _ = run(state, seed, rules=V20)
    assert s21.country("russia").stability == s20.country("russia").stability - 10
    assert s21.country("usa").stability == s20.country("usa").stability - 5


def test_investment_boom_doubles_the_pool(state: GameState) -> None:
    seed = seed_for("investment_boom")
    _, events = run(state, seed)
    credited = [e for e in events if isinstance(e, PrivateInvestmentsCredited)]
    assert credited, "the boom must leave the pool paying"
    assert {e.pool for e in credited} == {2 * 1000 * state.ecology // 100}


def test_energy_breakthrough_lifts_the_eco_gain(state: GameState) -> None:
    seed = seed_for("energy_breakthrough")
    orders = {"usa": CountryOrders(eco_programs=2)}
    s21, events = run(state, seed, orders)
    eco = [e.delta for e in events if e.type == "ecology_changed" and e.cause == "eco_program"]
    assert eco == [45, 45]  # +45 п.п. вместо +30 (the clamp's own line is separate)
    assert s21.ecology == min(100, state.ecology + 90)  # 100 % is the ceiling


def test_pandemic_shocks_everyone_and_cheapens_the_social_program(state: GameState) -> None:
    seed = seed_for("pandemic")
    orders = {"usa": CountryOrders(social_program=True)}
    _, events = run(state, seed, orders)
    deltas = {e.target: e.delta for e in effects_of(events, "pandemic")}
    assert deltas == {"russia": -5, "usa": -5, "france": -5, "iran": -5, "dprk": -5}
    spent = [e for e in events if e.type == "budget_spent" and e.action == "social_program"]
    assert [e.amount for e in spent] == [100]  # 150$ → 100$


def test_science_conference_discounts_research(state: GameState) -> None:
    seed = seed_for("science_conference")
    orders = {"usa": CountryOrders(nuclear_tech=True)}
    _, events = run(state, seed, orders)
    spent = [e for e in events if e.type == "budget_spent" and e.action == "nuclear_tech"]
    assert [e.amount for e in spent] == [V21.cost("nuclear_tech") - 100]


def test_summit_un_grows_the_docket_to_three(state: GameState) -> None:
    seed = seed_for("summit_un")
    orders = {
        "russia": CountryOrders(resolution="moratorium"),
        "usa": CountryOrders(resolution="eco_fund"),
        "france": CountryOrders(resolution="investigation"),
    }
    _, events = run(state, seed, orders)
    decided = [e for e in events if isinstance(e, ResolutionDecided)]
    assert [e.resolution for e in decided] == ["moratorium", "eco_fund", "investigation"]


def test_natural_disaster_hits_a_city_and_aid_heals(state: GameState) -> None:
    # A seed whose victim is not the USA: the helper needs someone else to send
    # the aid (a country cannot help itself).
    seed, owner_id = None, None
    for candidate in range(300):
        s = seed_for("natural_disaster", start=candidate)
        _, events = run(state, s)
        (hit,) = [e for e in effects_of(events, "natural_disaster") if e.effect == "development"]
        if state.city_owner(hit.target).id != "usa":
            seed, owner_id = s, state.city_owner(hit.target).id
            break
    assert seed is not None and owner_id is not None
    s_plain, events = run(state, seed)
    (hit,) = [e for e in effects_of(events, "natural_disaster") if e.effect == "development"]
    assert hit.delta == -20
    assert s_plain.find_city(hit.target)[1].development == 60 - 20
    assert not [e for e in effects_of(events, "natural_disaster") if e.effect == "aid_stability"]

    # The room helps: 300$ of aid approved for the victim buy +6 stability.
    aid = {"usa": CountryOrders(aid={owner_id: 300})}
    s_helped, helped_events = run(state, seed, aid)
    (bonus,) = [
        e for e in effects_of(helped_events, "natural_disaster") if e.effect == "aid_stability"
    ]
    assert (bonus.target, bonus.amount, bonus.delta) == (owner_id, 300, 6)
    assert s_helped.country(owner_id).stability == s_plain.country(owner_id).stability + 6


def test_documents_leak_publishes_an_arsenal(state: GameState) -> None:
    seed = seed_for("documents_leak")
    armed = state.model_copy(deep=True)
    for country in armed.countries:  # arm everyone: the pick's victim carries 2
        country.bombs, country.bombs_pending = 1, 1
    _, events = run(armed, seed)
    (leak,) = [e for e in effects_of(events, "documents_leak") if e.effect == "arsenal"]
    assert leak.delta == 2  # bombs + pending of the revealed country


def test_protest_wave_hits_the_least_stable(state: GameState) -> None:
    seed = seed_for("protest_wave")
    _, events = run(state, seed)
    (protest,) = [e for e in effects_of(events, "protest_wave") if e.effect == "stability"]
    # dprk starts at 70, everyone else at 60; the tie on 60 goes to the first id.
    assert (protest.target, protest.delta) == ("france", -10)


def test_olympic_games_pay_rating_points_to_the_most_stable(state: GameState) -> None:
    seed = seed_for("olympic_games")
    _, events = run(state, seed)
    (medal,) = [e for e in effects_of(events, "olympic_games") if e.effect == "rating"]
    assert (medal.target, medal.delta) == ("dprk", 10)
    _, plain = run(state, seed, rules=V20)
    s21, _ = run(state, seed)
    winner = s21.country("dprk").rating_score
    without = next(e for e in plain if isinstance(e, RatingUpdated) and e.target == "dprk").score
    assert winner - without == 10


def test_climate_summit_pays_stability_per_eco_program(state: GameState) -> None:
    seed = seed_for("climate_summit")
    orders = {"usa": CountryOrders(eco_programs=2), "france": CountryOrders(eco_programs=1)}
    s21, events = run(state, seed, orders)
    deltas = {e.target: e.delta for e in effects_of(events, "climate_summit")}
    assert deltas == {"usa": 20, "france": 10}
    # The stability recompute keeps the bonus: 60 + 20 + 2 (a good life) = 82.
    assert s21.country("usa").stability == 82


# --- the contract -------------------------------------------------------------


def test_pipeline_puts_events_between_sanctions_and_climate() -> None:
    p = V21.pipeline
    assert p.index("sanctions") < p.index("events") < p.index("climate")
    assert V21.params.events is not None and len(V21.params.events.deck) == 12
    assert {card.id for card in V21.params.events.deck} == set(EVENT_CARD_IDS)


def test_deck_rejects_unknown_or_duplicate_cards() -> None:
    with pytest.raises(ValidationError):
        EventsParams(deck=[EventCard(id="not_a_card", title="X")])
    with pytest.raises(ValidationError):
        EventsParams(
            deck=[EventCard(id="oil_shock", title="X"), EventCard(id="oil_shock", title="Y")]
        )
    with pytest.raises(ValidationError):
        EventsParams(deck=[])
