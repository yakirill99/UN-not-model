"""The hall screen's endpoints (design D7): read-only, token-gated.

Routes, all keyed by the random ``hall_token`` (never the sequential game
id — see services/hall.py for the secrecy reasoning):

* ``GET /api/hall/{token}`` — the board payload (``HallOut``), no-store
  with an ETag so the 7-second poller re-fetches honestly;
* ``GET /api/hall/{token}/teams`` — the joinable teams for the picker page
  (репорт 2026-12-08: the room enters ONLY through the hall QR, so the QR
  leads to /pick/:token where each player taps their own country);
* ``GET /api/hall/{token}/qr.svg`` — the entrance QR as SVG, immutable
  cache: the payload is the picker URL of this very token. The token in the
  payload is fine: the QR is shown ON the token-gated screen, and the token
  opens only the read-only board plus the room's own join codes.
"""

from __future__ import annotations

import json

from fastapi import APIRouter, Response

from arena.api.deps import SessionDep, SettingsDep
from arena.services import hall
from arena.services.hall import HallOut, HallTeam

router = APIRouter(prefix="/hall", tags=["hall"])


@router.get("/{token}", response_model=HallOut, summary="The projector board: read-only aggregates")
async def board(token: str, session: SessionDep) -> Response:
    out = await hall.hall_view(session, token)
    # no-store: the projector never replays a stale round from a cache; the
    # ETag lets the poller's conditional GET stay cheap instead. The response
    # model in the signature below feeds the OpenAPI schema (frontend types).
    return Response(
        content=out.model_dump_json(),
        media_type="application/json",
        headers={
            "Cache-Control": "no-store",
            "ETag": f'W/"hall-{token}-{out.round}-{out.phase}"',
        },
    )


@router.get(
    "/{token}/teams", response_model=list[HallTeam], summary="Joinable teams for the picker"
)
async def teams(token: str, session: SessionDep) -> Response:
    out = await hall.hall_teams(session, token)
    # Codes change never (they are the game's credentials); a short cache keeps
    # a classroom of freshly scanned phones from stampeding the database.
    return Response(
        content=json.dumps([t.model_dump() for t in out], ensure_ascii=False),
        media_type="application/json",
        headers={"Cache-Control": "public, max-age=60"},
    )


@router.get("/{token}/qr.svg", summary="The entrance QR as SVG (the picker page of this hall)")
async def qr(token: str, session: SessionDep, settings: SettingsDep) -> Response:
    await hall.hall_view(session, token)  # 404 on unknown tokens, same as the board
    svg = hall.qr_svg(hall.hall_qr_payload(settings.hall_base_url, token))
    return Response(
        svg,
        media_type="image/svg+xml",
        headers={"Cache-Control": "public, max-age=86400, immutable"},
    )
