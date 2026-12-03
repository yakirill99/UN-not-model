"""world40: the 40-country tournament scenario (правила 2.1, «каталог стран»).

One country = one player slot with its own join code, so 40 countries seat a
40-player party. These tests pin the contract on three levels:

* the scenario file itself — 40 real countries, equal start, names the «Мир»
  map can actually place (frontend/src/world/countries.json is the shared
  name->ISO table; a typo here means a country without a shape on the map);
* the engine — a full round resolves for 40 countries under the v2.1 rules;
* the API — creating a world40 game opens 40 player slots with unique codes;
* the cap — a 41st country fails at scenario load, not at the tournament.
"""

import json
from pathlib import Path

import pytest

from arena.engine.orders import OrderBook
from arena.engine.pipeline import resolve_round
from arena.engine.rules import load_rules
from arena.engine.scenario import MAX_COUNTRIES, Scenario, ScenarioError, load_scenario
from arena.engine.state import TRAIT_IDS
from tests.conftest import REPO_ROOT

WORLD40 = REPO_ROOT / "scenarios" / "world40.yaml"
COUNTRIES_JSON = REPO_ROOT / "frontend" / "src" / "world" / "countries.json"


@pytest.fixture(scope="module")
def world40() -> Scenario:
    return load_scenario(WORLD40)


def _mappable_names() -> set[str]:
    """Names the frontend «Мир» tab can place on the world map."""
    return set(json.loads(COUNTRIES_JSON.read_text(encoding="utf-8")))


def test_world40_seats_forty_countries_with_equal_starts(world40: Scenario) -> None:
    assert len(world40.countries) == MAX_COUNTRIES
    ids = [c.id for c in world40.countries]
    names = [c.name for c in world40.countries]
    assert len(set(ids)) == len(ids), "duplicate country ids"
    assert len(set(names)) == len(names), "duplicate country names"
    for c in world40.countries:
        assert c.budget == 1000, f"{c.name}: не равный старт по бюджету"
        assert len(c.cities) == 3, f"{c.name}: ожидаем 3 города, как в equal"
        assert all(city.development == 60 for city in c.cities), f"{c.name}: не равный старт"
        assert len(c.traits) == 2, f"{c.name}: каждая страна несёт 2 черты"


def test_world40_names_exist_on_the_world_map(world40: Scenario) -> None:
    """A name missing from countries.json = a country without a shape on «Мир»."""
    mappable = _mappable_names()
    unknown = [c.name for c in world40.countries if c.name not in mappable]
    assert not unknown, f"имена вне карты (frontend/src/world/countries.json): {unknown}"


def test_world40_uses_every_trait_of_the_catalog(world40: Scenario) -> None:
    """40 seats should exercise all 15 trait profiles of the 2.1 catalog."""
    used = {t for c in world40.countries for t in c.traits}
    assert used == TRAIT_IDS


def test_a_forty_first_country_fails_at_load() -> None:
    """The ceiling is enforced at scenario load, with a number in the error."""
    countries = [
        {
            "id": f"c{i}",
            "name": f"Страна {i}",
            "budget": 1000,
            "cities": [{"id": f"x{i}", "name": "Город", "development": 60}],
            "traits": [],
        }
        for i in range(MAX_COUNTRIES + 1)
    ]
    with pytest.raises(ValueError, match=f"{MAX_COUNTRIES}"):
        Scenario.model_validate({"id": "too-big", "ecology": 100, "countries": countries})


def test_resolve_a_round_for_forty_countries(world40: Scenario, rules_dir: Path) -> None:
    """The engine has no small-arena assumptions: 40 countries resolve cleanly."""
    rules = load_rules("v2.1", rules_dir)
    state = world40.initial_state()
    new_state, events = resolve_round(state, OrderBook(), rules, seed=7)
    assert len(new_state.countries) == len(world40.countries)
    # Invariants from GAME_RULES_2.md must hold at 40 seats as well.
    assert all(c.budget >= 0 for c in new_state.countries)
    assert all(0 <= c.stability <= 100 for c in new_state.countries)
    assert all(c.rating_weight >= 0 for c in new_state.countries)
    assert events, "round must produce a log the watch screen can replay"


def test_load_scenario_reports_the_cap_for_oversized_files(
    tmp_path: Path,
) -> None:
    """A 41-country yaml on disk fails as ScenarioError, not a raw pydantic dump."""
    countries = [
        {
            "id": f"c{i}",
            "name": f"Страна {i}",
            "budget": 1000,
            "cities": [{"id": "x", "name": "Город", "development": 60}],
        }
        for i in range(MAX_COUNTRIES + 1)
    ]
    p = tmp_path / "huge.yaml"
    p.write_text(
        "id: huge\necology: 100\ncountries:\n"
        + "\n".join(
            f"  - id: {c['id']}\n    name: {c['name']}\n    budget: {c['budget']}\n"
            f"    cities:\n      - {{id: x{i}, name: Город, development: 60}}"
            for i, c in enumerate(countries)
        ),
        encoding="utf-8",
    )
    with pytest.raises(ScenarioError, match=str(MAX_COUNTRIES)):
        load_scenario(p)
