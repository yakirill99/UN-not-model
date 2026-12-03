"""Scenario loading: scenarios/*.yaml -> initial GameState.

Starting conditions are kept separate from rules.
"""

from __future__ import annotations

from pathlib import Path

from pydantic import Field, model_validator

from arena.engine.state import TRAIT_IDS, ArenaModel, Country, GameState


class ScenarioError(ValueError):
    """Scenario file cannot be loaded or is inconsistent."""


# The arena's seat count: one country = one player slot with its own join code.
# world40.yaml fills it completely; a scenario with more is a balance mistake,
# not a hosting plan — the «Мир» screen, the team table and the standings are
# sized for this ceiling (правила 2.1, «каталог стран»).
MAX_COUNTRIES = 40

# A game needs an opponent: fewer than two seats is a solo monologue.
MIN_COUNTRIES = 2


class Scenario(ArenaModel):
    id: str
    title: str = ""
    ecology: int = Field(description="Starting world ecology in percent")
    countries: list[Country] = Field(min_length=1)
    # country id -> region id, for the host's «pick N seats, spread them over
    # the map» submenu (правила 2.1). Countries without a mapping fall into
    # the catch-all «world» bucket; the engine never reads this — the roster
    # is sized once, at game creation.
    regions: dict[str, str] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _unique_ids(self) -> Scenario:
        # GameState enforces the same invariants; validating here gives the error
        # the scenario's file name instead of a state dump.
        GameState(round=1, ecology=self.ecology, countries=self.countries)
        return self

    @model_validator(mode="after")
    def _country_cap(self) -> Scenario:
        # 40 is the arena ceiling: a bigger scenario would create more join
        # codes than the screens can seat, so it fails at load, not at the
        # tournament.
        if len(self.countries) > MAX_COUNTRIES:
            raise ValueError(
                f"scenario has {len(self.countries)} countries; "
                f"the arena seats at most {MAX_COUNTRIES}"
            )
        return self

    @model_validator(mode="after")
    def _known_traits(self) -> Scenario:
        # A trait id the engine does not know would silently do nothing — a typo
        # must fail at load, not hide in the balance.
        unknown = {t for c in self.countries for t in c.traits} - TRAIT_IDS
        if unknown:
            raise ValueError(f"unknown trait ids: {sorted(unknown)}; known: {sorted(TRAIT_IDS)}")
        return self

    @model_validator(mode="after")
    def _region_keys_exist(self) -> Scenario:
        # A region mapping for a country that is not in the scenario is a typo
        # in the yaml — fail at load, not as a silently empty region.
        unknown = set(self.regions) - {c.id for c in self.countries}
        if unknown:
            raise ValueError(f"regions for unknown countries: {sorted(unknown)}")
        return self

    def region_of(self, country_id: str) -> str:
        """The country's region, «world» when the scenario has no mapping."""
        return self.regions.get(country_id, "world")

    def initial_state(self) -> GameState:
        return GameState(round=1, ecology=self.ecology, countries=self.countries)


def load_scenario(path: Path) -> Scenario:
    if not path.is_file():
        raise ScenarioError(f"scenario file not found: {path}")
    with path.open(encoding="utf-8") as f:
        data = f.read()
    try:
        return Scenario.model_validate(_parse_yaml(data, path))
    except ValueError as exc:
        raise ScenarioError(f"{path}: {exc}") from exc


def _parse_yaml(text: str, path: Path) -> dict[str, object]:
    import yaml

    data = yaml.safe_load(text)
    if not isinstance(data, dict):
        raise ScenarioError(f"{path}: top level must be a mapping")
    return data
