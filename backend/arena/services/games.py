"""Game lifecycle: create a game, join it, list its state.

``create_game`` freezes the rules (after extends + overrides) and the initial state
into the database, so a game keeps playing by the rules it started with even if
rules/*.yaml changes later.
"""

from __future__ import annotations

import random
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from arena.agents.bots import BOTS
from arena.db.models import Game, Player, Round, StateSnapshot
from arena.engine.rules import RulesError, RuleSet, deep_merge, load_rules
from arena.engine.scenario import (
    MAX_COUNTRIES,
    MIN_COUNTRIES,
    Scenario,
    ScenarioError,
    load_scenario,
)
from arena.engine.state import STATE_SCHEMA_VERSION, Country, GameState
from arena.services.auth import Principal, new_code
from arena.services.errors import Conflict, InvalidInput, NotFound
from arena.settings import Settings


class BotSlot(BaseModel):
    country_id: str
    bot: str


class CreateGame(BaseModel):
    model_config = {
        "json_schema_extra": {
            "examples": [
                {
                    "rules": "v1.0",
                    "scenario": "smolny",
                    "seed": 1,
                    "title": "Тестовая партия",
                    "mode": "playtest",
                    "overrides": {},
                    "bots": [
                        {"country_id": "dprk", "bot": "aggressor"},
                        {"country_id": "iran", "bot": "economist"},
                    ],
                }
            ]
        }
    }

    rules: str = "v1.0"
    scenario: str = "smolny"
    seed: int = Field(default=0, ge=0)
    title: str = ""
    mode: str = Field(default="live", pattern="^(live|playtest)$")
    overrides: dict[str, Any] = Field(
        default_factory=dict, description="Deep-merged over the rules"
    )
    bots: list[BotSlot] = Field(default_factory=list)
    # How many seats the game seats. None (default) seats the whole scenario —
    # the classic 5-странная партия and the seed_demo flow stay untouched.
    country_count: int | None = Field(
        default=None, ge=MIN_COUNTRIES, le=MAX_COUNTRIES, description="Proportional regional pick"
    )
    # The exact roster, in the host's order: what the submenu submits after
    # the host edits the proposed pick (каждого можно удалить, добавить,
    # поменять страну). Wins over ``country_count``.
    country_ids: list[str] | None = Field(
        default=None, min_length=MIN_COUNTRIES, description="Explicit roster (host-edited)"
    )


class RosterRequest(BaseModel):
    """«What would N seats look like?» — the submenu's preview call."""

    scenario: str = "world40"
    country_count: int = Field(ge=MIN_COUNTRIES, le=MAX_COUNTRIES)
    seed: int = Field(default=0, ge=0)


class RosterSlot(BaseModel):
    country_id: str
    name: str
    region: str


class RosterPreview(BaseModel):
    """The proposed pick plus the free pool to swap seats against."""

    scenario_id: str
    count: int
    slots: list[RosterSlot]
    by_region: dict[str, int]
    pool: list[RosterSlot]


class PlayerInfo(BaseModel):
    country_id: str
    name: str
    kind: str
    joined: bool
    join_code: str | None = None  # only shown to the host


class GameInfo(BaseModel):
    id: uuid.UUID
    title: str
    mode: str
    status: str
    rules_version: str
    scenario_id: str
    seed: int
    current_round: int
    rounds_total: int
    phase: str
    players: list[PlayerInfo]
    host_code: str | None = None  # only on creation / for the host
    # The projector screen URL's token (design D7): host-only, like host_code.
    hall_token: str | None = None


def _rules_dir(settings: Settings) -> Path:
    return (Path(__file__).resolve().parents[2] / settings.rules_dir).resolve()


def _scenarios_dir(settings: Settings) -> Path:
    return (Path(__file__).resolve().parents[2] / settings.scenarios_dir).resolve()


def _allocate_by_region(count: int, region_sizes: dict[str, int]) -> dict[str, int]:
    """Spread ``count`` seats over regions proportionally (largest remainder).

    Пропорционально странам полушария: a region holding half the
    catalog gets half the seats. Floors first, then the leftovers go to the
    regions with the largest fractional remainders; ties break by region id
    so the split is reproducible. No region can exceed its own size — the
    quota of a region never passes its catalog share.
    """
    total = sum(region_sizes.values())
    if total == 0 or count >= total:
        # Trivial: everything the scenario has (or a degenerate empty map).
        return dict(region_sizes)
    exact = {region: count * size / total for region, size in region_sizes.items()}
    alloc = {region: int(quota) for region, quota in exact.items()}
    leftover = count - sum(alloc.values())
    by_remainder = sorted(region_sizes, key=lambda r: (-(exact[r] - alloc[r]), r))
    for region in by_remainder[:leftover]:
        alloc[region] += 1
    return alloc


def _pick_roster(scenario: Scenario, count: int, seed: int) -> list[Country]:
    """The proposed seats: regional allocation, seeded pick inside each region.

    Seeded with the game's own ``seed``: same seed → same roster, so the
    preview the host saw is the game that gets created. The pick order is
    region-major (sorted region ids) — stable regardless of yaml ordering.
    """
    regions: dict[str, list[str]] = {}
    for c in scenario.countries:
        regions.setdefault(scenario.region_of(c.id), []).append(c.id)
    alloc = _allocate_by_region(count, {r: len(ids) for r, ids in regions.items()})
    rng = random.Random(seed)
    picked: list[str] = []
    for region in sorted(alloc):
        pool = sorted(regions[region])
        rng.shuffle(pool)
        picked += pool[: alloc[region]]
    by_id = {c.id: c for c in scenario.countries}
    return [by_id[i] for i in picked]


def _preview_slots(countries: list[Country], scenario: Scenario) -> list[RosterSlot]:
    return [
        RosterSlot(country_id=c.id, name=c.name, region=scenario.region_of(c.id)) for c in countries
    ]


def preview_roster(settings: Settings, req: RosterRequest) -> RosterPreview:
    """The submenu's dry run: what ``country_count`` seats would look like."""
    try:
        scenario = load_scenario(_scenarios_dir(settings) / f"{req.scenario}.yaml")
    except ScenarioError as exc:
        raise InvalidInput(str(exc)) from exc
    count = min(req.country_count, len(scenario.countries))
    chosen = _pick_roster(scenario, count, req.seed)
    chosen_ids = {c.id for c in chosen}
    pool = _preview_slots([c for c in scenario.countries if c.id not in chosen_ids], scenario)
    return RosterPreview(
        scenario_id=scenario.id,
        count=count,
        slots=_preview_slots(chosen, scenario),
        by_region={
            r: sum(1 for c in chosen if scenario.region_of(c.id) == r)
            for r in sorted({scenario.region_of(c.id) for c in chosen})
        },
        pool=pool,
    )


def _roster_for(scenario: Scenario, req: CreateGame) -> list[Country]:
    """Which countries seat the game: explicit ids, a count, or the whole scenario."""
    if req.country_ids is not None and req.country_count is not None:
        raise InvalidInput("pass either country_ids or country_count, not both")
    by_id = {c.id: c for c in scenario.countries}
    if req.country_ids is not None:
        if dup := sorted({i for i in req.country_ids if req.country_ids.count(i) > 1}):
            raise InvalidInput(f"duplicate countries in roster: {dup}")
        if unknown := sorted(set(req.country_ids) - set(by_id)):
            raise InvalidInput(f"unknown countries for {scenario.id}: {unknown}")
        return [by_id[i] for i in req.country_ids]
    if req.country_count is not None:
        return _pick_roster(scenario, req.country_count, req.seed)
    return list(scenario.countries)


async def create_game(session: AsyncSession, req: CreateGame, settings: Settings) -> GameInfo:
    try:
        rules = load_rules(req.rules, _rules_dir(settings))
        if req.overrides:
            rules = RuleSet.model_validate(deep_merge(rules.model_dump(), req.overrides))
        scenario = load_scenario(_scenarios_dir(settings) / f"{req.scenario}.yaml")
    except (RulesError, ScenarioError, ValueError) as exc:
        raise InvalidInput(str(exc)) from exc
    roster = _roster_for(scenario, req)
    bots = {b.country_id: b.bot for b in req.bots}
    known = {c.id for c in roster}
    if unknown := set(bots) - known:
        raise InvalidInput(f"bots for countries outside the roster: {sorted(unknown)}")
    if bad := sorted(set(bots.values()) - set(BOTS)):
        raise InvalidInput(f"unknown bots {bad}; known: {sorted(BOTS)}")

    initial = GameState(round=1, ecology=scenario.ecology, countries=roster)
    game = Game(
        title=req.title or scenario.title,
        mode=req.mode,
        rules_version=rules.version,
        rules_snapshot=rules.model_dump(mode="json"),
        scenario_id=scenario.id,
        seed=req.seed,
        host_code=new_code("HOST"),
        hall_token=new_code("HALL", length=12),
    )
    game.players = [
        Player(
            country_id=c.id,
            display_name=c.name,
            kind="bot" if c.id in bots else "human",
            agent_config={"bot": bots[c.id]} if c.id in bots else {},
            join_code=new_code(c.id[:3].upper()),
            joined_at=datetime.now(UTC) if c.id in bots else None,
        )
        for c in roster
    ]
    game.rounds = [Round(number=1)]
    session.add(game)
    await session.flush()
    session.add(
        StateSnapshot(
            game_id=game.id,
            round_number=0,
            state_schema_version=STATE_SCHEMA_VERSION,
            state=initial.model_dump(mode="json"),
        )
    )
    await session.commit()
    return await game_info(session, game.id, for_host=True)


async def get_game(session: AsyncSession, game_id: uuid.UUID) -> Game:
    game = await session.get(Game, game_id, options=[selectinload(Game.players)])
    if game is None:
        raise NotFound(f"game {game_id} not found")
    return game


async def game_info(session: AsyncSession, game_id: uuid.UUID, for_host: bool = False) -> GameInfo:
    game = await get_game(session, game_id)
    rules = RuleSet.model_validate(game.rules_snapshot)
    return GameInfo(
        id=game.id,
        title=game.title,
        mode=game.mode,
        status=game.status,
        rules_version=game.rules_version,
        scenario_id=game.scenario_id,
        seed=game.seed,
        current_round=game.current_round,
        rounds_total=rules.params.rounds,
        phase=game.phase,
        players=[
            PlayerInfo(
                country_id=p.country_id,
                name=p.display_name,
                kind=p.kind,
                joined=p.joined_at is not None,
                join_code=p.join_code if for_host else None,
            )
            for p in sorted(game.players, key=lambda p: p.country_id)
        ],
        host_code=game.host_code if for_host else None,
        hall_token=game.hall_token if for_host else None,
    )


async def join(session: AsyncSession, code: str) -> Principal:
    """Exchange an access code for a principal (the API turns it into a JWT)."""
    code = code.strip().upper()
    game = (await session.execute(select(Game).where(Game.host_code == code))).scalar_one_or_none()
    if game is not None:
        return Principal(game_id=game.id, role="host")
    player = (
        await session.execute(select(Player).where(Player.join_code == code))
    ).scalar_one_or_none()
    if player is None:
        raise NotFound("unknown code")
    if player.kind != "human":
        raise Conflict(f"{player.country_id} is controlled by a bot")
    if player.joined_at is None:
        player.joined_at = datetime.now(UTC)
        await session.commit()
    return Principal(game_id=player.game_id, role="player", country_id=player.country_id)


async def load_state(
    session: AsyncSession, game_id: uuid.UUID, round_number: int | None = None
) -> GameState:
    """Latest snapshot (or the one after ``round_number``) as an engine state."""
    q = select(StateSnapshot).where(StateSnapshot.game_id == game_id)
    q = (
        q.where(StateSnapshot.round_number == round_number)
        if round_number is not None
        else q.order_by(StateSnapshot.round_number.desc()).limit(1)
    )
    snap = (await session.execute(q)).scalar_one_or_none()
    if snap is None:
        raise NotFound(f"no state for game {game_id}")
    return GameState.model_validate(snap.state)


def rules_of(game: Game) -> RuleSet:
    return RuleSet.model_validate(game.rules_snapshot)
