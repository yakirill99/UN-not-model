"""The hall screen's endpoints (design D7): read-only, token-gated.

Two routes, both keyed by the random ``hall_token`` (never the sequential
game id — see services/hall.py for the secrecy reasoning):

* ``GET /api/hall/{token}`` — the board payload (``HallOut``), no-store
  with an ETag so the 7-second poller re-fetches honestly;
* ``GET /api/hall/{token}/qr.svg`` — the entrance QR as SVG, immutable
  cache: the payload depends only on the join code and the site origin.
"""

from __future__ import annotations

from fastapi import APIRouter, Response

from arena.api.deps import SessionDep, SettingsDep
from arena.services import hall
from arena.services.hall import HallOut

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


@router.get("/{token}/qr.svg", summary="The entrance QR as SVG (the site, never the token)")
async def qr(token: str, session: SessionDep, settings: SettingsDep) -> Response:
    await hall.hall_view(session, token)  # 404 on unknown tokens, same as the board
    # The QR leads to the site's welcome page; the token never appears in it.
    svg = hall.qr_svg(settings.hall_base_url)
    return Response(
        svg,
        media_type="image/svg+xml",
        headers={"Cache-Control": "public, max-age=86400, immutable"},
    )
