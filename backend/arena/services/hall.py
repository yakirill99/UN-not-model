"""The hall screen's read-only view (design sprint D7, SURFACES.md §3).

The projector is watched by everyone in the room and controlled by nobody,
so its data is one-way and coarse: round numbers, phase and per-country
aggregates. Access rides a random ``hall_token`` — not the sequential game
id (enumerate = read all games) and not the host session (the projector
laptop is not the host's laptop).

What is deliberately in and out (SURFACES.md §7, §9):

* IN: the join code — the screen's whole point is a live entrance (QR +
  short code) for the room; it is a join credential, not a read one.
* OUT: host_code, player names, orders, submitted flags — personal/host data.

An unknown token is a 404, the response is never cached (``no-store``) and
carries an ETag for the poller's sake.
"""

from __future__ import annotations

import uuid

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from arena.db.models import Game
from arena.engine.state import score_of
from arena.services.auth import new_code
from arena.services.errors import NotFound
from arena.services.games import get_game, load_state, rules_of


class HallCountry(BaseModel):
    """One column of the board: aggregates only, no personal data."""

    id: str
    name: str
    life: int  # 1/100 of a percent, as everywhere in the engine
    budget: int  # whole dollars — the room reads the ballpark


class HallOut(BaseModel):
    """The whole projector payload in one response."""

    title: str
    round: int
    rounds_total: int
    phase: str
    status: str
    ecology: int  # world ecology, percent — the board's one shared number
    join_code: str  # the live entrance (SURFACES §7) — QR + short code
    countries: list[HallCountry]


async def hall_view(session: AsyncSession, token: str) -> HallOut:
    game = (
        await session.execute(
            select(Game).where(Game.hall_token == token).options(selectinload(Game.players))
        )
    ).scalar_one_or_none()
    if game is None:
        raise NotFound(f"hall {token[:8]}… not found")
    state = await load_state(session, game.id)
    rules = rules_of(game)
    major = int(rules.version.split(".")[0])
    humans = [p for p in sorted(game.players, key=lambda p: p.country_id) if p.kind != "bot"]
    join_code = humans[0].join_code if humans else ""
    ordered = sorted(state.countries, key=lambda c: -score_of(c, major))
    return HallOut(
        title=game.title,
        round=game.current_round,
        rounds_total=rules.params.rounds,
        phase=game.phase,
        status=game.status,
        ecology=state.ecology,
        join_code=join_code,
        countries=[
            HallCountry(
                id=c.id,
                name=c.name,
                life=c.average_life_level,
                budget=c.budget,
            )
            for c in ordered
        ],
    )


class HallTeam(BaseModel):
    """One joinable team on the picker page: the room reads its own codes.

    Join codes are a room credential, not a secret from the room (SURFACES §7
    already puts one on the projector) — the hall QR now leads to a page that
    lists them all, so a player scans once and taps their own country.
    """

    id: str
    name: str
    code: str


async def hall_teams(session: AsyncSession, token: str) -> list[HallTeam]:
    """The human teams of the token's game, for the /pick/:token page."""
    game = (
        await session.execute(
            select(Game).where(Game.hall_token == token).options(selectinload(Game.players))
        )
    ).scalar_one_or_none()
    if game is None:
        raise NotFound(f"hall {token[:8]}… not found")
    return [
        HallTeam(id=p.country_id, name=p.display_name or p.country_id, code=p.join_code)
        for p in sorted(game.players, key=lambda p: p.country_id)
        if p.kind != "bot" and p.join_code
    ]


async def issue_hall_token(session: AsyncSession, game_id: uuid.UUID) -> str:
    """Give the game its projector token if it has none yet; return it either way."""
    game = await get_game(session, game_id)
    if game.hall_token is None:
        game.hall_token = new_code("HALL", length=12)
        await session.commit()
    return game.hall_token


def hall_qr_payload(base_url: str, token: str) -> str:
    """The link the hall's ONE QR encodes (репорт 2026-12-08, п.3): the hall's
    own picker page — scan, tap your country, you are in. The token rides the
    path by design now: the QR is displayed on the token-gated screen itself,
    and the token opens only the read-only board plus the room's join codes.
    """
    return f"{base_url.rstrip('/')}/pick/{token}"


def qr_svg(payload: str) -> str:
    """A QR as SVG on a white tile.

    The WHITE background is not styling but the fix for the «чёрные
    квадраты» report: segno's default SVG has a transparent back, and dark
    modules on the hall's dark theme read as a solid black square. Ink stays
    near-black; error correction Q survives dirt and glare (§8.8 is about
    frontend deps; this is a server-side generation, so no ADR needed).
    """
    import io

    import segno

    buf = io.BytesIO()
    segno.make(payload, error="q").save(
        buf, kind="svg", scale=8, border=4, xmldecl=False, dark="#101519", light="#ffffff"
    )
    return buf.getvalue().decode()


def team_qr_payload(base_url: str, join_code: str) -> str:
    """The deep link a team's QR encodes: welcome page with the code prefilled."""
    return f"{base_url.rstrip('/')}/?code={join_code}"


__all__ = [
    "HallCountry",
    "HallOut",
    "HallTeam",
    "hall_qr_payload",
    "hall_teams",
    "hall_view",
    "issue_hall_token",
    "qr_svg",
]
