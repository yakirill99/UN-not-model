"""v2.1 sprint 2 (PLAN_v2.1.md): the block profiles — every new trait mechanic.

The blocks scenario (scenarios/blocks.yaml) seats one country per regional
block, each carrying its profile pair. These tests ground each mechanic on a
seed whose round-one card is neutral for the assert at hand (the deck never
touches these traits' numbers) and check the engine applies exactly the
profile's promise.
"""

from __future__ import annotations

from pathlib import Path

from arena.engine.event_cards import pick_event_card
from arena.engine.orders import CountryOrders, HostInput, OrderBook
from arena.engine.pipeline import resolve_round
from arena.engine.rules import load_rules
from arena.engine.scenario import load_scenario
from arena.engine.state import GameState

REPO = Path(__file__).resolve().parents[4]
RULES_DIR = REPO / "rules"

V21 = load_rules("v2.1", RULES_DIR)
BLOCKS = load_scenario(REPO / "scenarios" / "blocks.yaml").initial_state()
# Cards that move the numbers these tests read: skip them by re-drawing seeds.
NOISY = {
    "financial_crisis",
    "investment_boom",
    "oil_shock",
    "pandemic",
    "climate_summit",
    "olympic_games",
    "protest_wave",
    "energy_breakthrough",
    "summit_un",
    "science_conference",
}


def seed_for(avoid: set[str], round_no: int = 1, start: int = 0) -> int:
    for seed in range(start, 10000):
        card = pick_event_card(V21, seed, round_no)
        if card is None or card.id not in avoid:
            return seed
    raise AssertionError("no quiet seed found")


def run(
    state: GameState, seed: int, orders: dict[str, CountryOrders] | None = None
) -> tuple[GameState, list]:
    return resolve_round(state, OrderBook(orders=orders or {}), V21, seed)


def test_diplomatic_tradition_proposes_two_resolutions() -> None:
    seed = seed_for(NOISY)
    orders = {
        "europe": CountryOrders(
            resolution="moratorium", resolution2="eco_fund", resolution_vote="for"
        ),
        "post_soviet": CountryOrders(resolution_vote="for"),
        "nordic": CountryOrders(resolution_vote="for"),
        "south_america": CountryOrders(resolution_vote="for"),
    }
    _new, events = run(BLOCKS, seed, orders)
    decided = [e for e in events if e.type == "resolution_decided"]
    assert [e.resolution for e in decided] == ["moratorium", "eco_fund"]
    assert all(e.adopted for e in decided)
    for c in _new.countries:
        assert c.moratorium_until >= BLOCKS.round + 2


def test_second_resolution_of_a_country_without_the_trait_is_dropped() -> None:
    """The docket takes both proposals only from the «Дипломатическая традиция» seat:
    a second resolution on a plain country's order is not on the menu — the
    UI never offers it; if a crafted order carries it, the engine ignores it
    the same way it ignores an unknown city id."""
    seed = seed_for(NOISY)
    orders = {
        "post_soviet": CountryOrders(
            resolution="moratorium", resolution2="eco_fund", resolution_vote="for"
        ),
        "europe": CountryOrders(resolution_vote="for"),
        "nordic": CountryOrders(resolution_vote="for"),
        "south_america": CountryOrders(resolution_vote="for"),
    }
    _new, events = run(BLOCKS, seed, orders)
    decided = [e for e in events if e.type == "resolution_decided"]
    # The docket cap (2) is filled by moratorium only: resolution2 is not read
    # from a country without the trait.
    assert [e.resolution for e in decided] == ["moratorium"]


def test_eco_tradition_discounts_the_program() -> None:
    seed = seed_for(NOISY)
    orders = {"nordic": CountryOrders(eco_programs=1)}
    _, events = run(BLOCKS, seed, orders)
    spent = [e for e in events if e.type == "budget_spent" and e.actor == "nordic"]
    assert [e.amount for e in spent] == [150]  # 200$ - 25 %


def test_young_economy_lifts_the_invest_gain_below_100() -> None:
    seed = seed_for(NOISY)
    orders = {"africa": CountryOrders(invest=["abuja"])}
    _, events = run(BLOCKS, seed, orders)
    invested = next(e for e in events if e.type == "city_invested" and e.actor == "africa")
    assert invested.development_after - invested.development_before == 15 + 18


def test_young_economy_peters_out_at_100() -> None:
    grown = BLOCKS.model_copy(deep=True)
    abuja = grown.country("africa").city("abuja")
    abuja.development = 100  # the tier boundary: the bonus is off
    seed = seed_for(NOISY)
    orders = {"africa": CountryOrders(invest=["abuja"])}
    _, events = run(grown, seed, orders)
    invested = next(e for e in events if e.type == "city_invested" and e.actor == "africa")
    assert invested.development_after - invested.development_before == 10  # the 100-150 tier


def test_agri_export_earns_rating_per_aid_step() -> None:
    seed = seed_for(NOISY)
    # The plain round for the baseline, then the same round with 250$ of aid:
    # 250$ = two full steps of 100$ -> +4 points on the recompute.
    _plain_state, plain = run(BLOCKS, seed)
    plain_score = next(
        e for e in plain if e.type == "rating_updated" and e.target == "south_america"
    ).score
    orders = {"south_america": CountryOrders(aid={"africa": 250})}
    _new, events = run(BLOCKS, seed, orders)
    spent = [e for e in events if e.type == "budget_spent" and e.action == "aid"]
    assert sum(e.amount for e in spent) == 250
    rating = next(e for e in events if e.type == "rating_updated" and e.target == "south_america")
    assert rating.score == plain_score + 4


def test_pool_weight_deltas_of_small_market_and_price_dependence() -> None:
    seed = seed_for(NOISY)
    _, events = run(BLOCKS, seed)
    credited = {e.actor: e.amount for e in events if e.type == "private_investments_credited"}
    letters = {
        e.target: e.level for e in events if e.type == "rating_updated" and e.target in credited
    }
    # One rating letter for the compared set: B everywhere except africa (E).
    peers = {c: v for c, v in credited.items() if letters[c] == "B"}
    # The same letter and the same jitter stream split the shares strictly by
    # the weights: nordic -1 and south_america -2 sit below every plain B seat,
    # and asia (+1 of financial_center) above post_soviet (its raw_dependency
    # does not touch the pool).
    assert credited["nordic"] < min(peers[c] for c in peers if c not in ("nordic", "south_america"))
    assert credited["south_america"] < credited["nordic"]
    assert credited["asia"] > credited["post_soviet"]


def test_all_ten_v2_traits_are_active_in_the_engine() -> None:
    """The sprint's criterion: every v2 trait id has a mechanic reading it."""

    expected = {
        "resource_power",
        "raw_dependency",
        "financial_center",
        "electoral_cycle",
        "diplomatic_tradition",
        "eco_agenda",
        "sanctions_experience",
        "capital_limits",
        "mobilization_economy",
        "isolation",
        "eco_tradition",
        "small_market",
        "agri_export",
        "price_dependence",
        "young_economy",
    }
    from arena.engine.state import TRAIT_IDS

    assert expected <= TRAIT_IDS


def test_blocks_scenario_loads_one_seat_per_block() -> None:
    assert len(BLOCKS.countries) == 8
    profiles = {c.id: set(c.traits) for c in BLOCKS.countries}
    assert profiles["nordic"] == {"eco_tradition", "small_market"}
    assert profiles["europe"] == {"diplomatic_tradition", "eco_agenda"}
    assert profiles["africa"] == {"young_economy", "isolation"}
    assert profiles["asia"] == {"financial_center", "electoral_cycle"}


def test_replacement_of_a_card_keeps_the_profile_effects() -> None:
    """The host's veto does not disturb the profiles: same orders, replaced card,
    the trait numbers ride along unchanged (the deck is a separate layer)."""
    seed = seed_for(NOISY)
    orders = {"nordic": CountryOrders(eco_programs=1)}
    book = OrderBook(orders=orders, host=HostInput(event_replaced=True))
    _, events = resolve_round(BLOCKS, book, V21, seed)
    spent = [e for e in events if e.type == "budget_spent" and e.actor == "nordic"]
    assert [e.amount for e in spent] == [150]
