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


async def issue_hall_token(session: AsyncSession, game_id: uuid.UUID) -> str:
    """Give the game its projector token if it has none yet; return it either way."""
    game = await get_game(session, game_id)
    if game.hall_token is None:
        game.hall_token = new_code("HALL", length=12)
        await session.commit()
    return game.hall_token


def qr_svg(base_url: str) -> str:
    """The entrance QR as SVG: the site's welcome page, never the hall token.

    The room's ask (2026-12-02): the QR is «просто сайт» — участники
    сканируют, попадают на страницу входа и вводят свой код. No player's
    join code is baked into the link; the code stays on the board as text
    (HallOut.join_code).
    Error correction Q: a projector-grade code survives dirt and glare;
    dark-on-light keeps the contract's ink-on-paper contrast (§8.8 is about
    frontend deps; this is a server-side generation, so no ADR needed).
    """
    import io

    import segno

    url = base_url.rstrip("/")
    buf = io.BytesIO()
    segno.make(url, error="q").save(buf, kind="svg", scale=8, border=4, xmldecl=False)
    return buf.getvalue().decode()


__all__ = ["HallCountry", "HallOut", "hall_view", "issue_hall_token", "qr_svg"]
