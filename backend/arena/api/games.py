from __future__ import annotations

import uuid

from fastapi import APIRouter, Query, Response

from arena.api.deps import GamePrincipal, HostPrincipal, PlayerPrincipal, SessionDep, SettingsDep
from arena.engine.actions import ActionSpace
from arena.engine.events import AnyEvent
from arena.engine.observe import Observation, visible_events
from arena.engine.orders import CountryOrders
from arena.engine.runner import Divergence, GameLog
from arena.engine.state import GameState
from arena.services import export, games, hall, rounds
from arena.services.errors import NotFound
from arena.services.games import CreateGame, GameInfo, RosterPreview, RosterRequest

router = APIRouter(prefix="/games", tags=["games"])


@router.post("", status_code=201, summary="Create a game (returns host and team codes)")
async def create(req: CreateGame, session: SessionDep, settings: SettingsDep) -> GameInfo:
    return await games.create_game(session, req, settings)


@router.post("/preview", summary="Propose a roster for N seats (the create-game submenu's dry run)")
async def preview(req: RosterRequest, settings: SettingsDep) -> RosterPreview:
    return games.preview_roster(settings, req)


@router.get("/{game_id}", summary="Game overview; codes only for the host")
async def info(game_id: uuid.UUID, principal: GamePrincipal, session: SessionDep) -> GameInfo:
    return await games.game_info(session, game_id, for_host=principal.is_host)


# --- player -------------------------------------------------------------------


@router.get("/{game_id}/observation", summary="What my country sees")
async def observation(
    game_id: uuid.UUID, principal: PlayerPrincipal, session: SessionDep
) -> Observation:
    return await rounds.get_observation(session, game_id, principal.require_country())


@router.get("/{game_id}/action-space", summary="What my country may do this round")
async def action_space(
    game_id: uuid.UUID, principal: PlayerPrincipal, session: SessionDep
) -> ActionSpace:
    return await rounds.get_action_space(session, game_id, principal.require_country())


@router.put("/{game_id}/orders", status_code=204, summary="Submit (or replace) my orders")
async def submit(
    game_id: uuid.UUID, orders: CountryOrders, principal: PlayerPrincipal, session: SessionDep
) -> None:
    await rounds.submit_orders(session, game_id, principal.require_country(), orders)


# --- shared -------------------------------------------------------------------


@router.get("/{game_id}/round", summary="Round status")
async def round_status(
    game_id: uuid.UUID, principal: GamePrincipal, session: SessionDep
) -> rounds.RoundStatus:
    status = await rounds.get_round_status(session, game_id)
    if not principal.is_host:  # players learn only about themselves
        me = principal.require_country()
        status.submitted = {me: status.submitted.get(me, False)}
        status.laugh_winner = None
    return status


@router.get("/{game_id}/events", summary="Events of a round, filtered by what I may see")
async def events(
    game_id: uuid.UUID,
    principal: GamePrincipal,
    session: SessionDep,
    round: int = Query(ge=1),
) -> list[AnyEvent]:
    evs = await rounds.load_round_events(session, game_id, round)
    if principal.is_host:
        return evs  # type: ignore[return-value]
    return visible_events(evs, principal.require_country())


# --- host ---------------------------------------------------------------------


@router.get(
    "/{game_id}/teams/{country_id}/qr.svg",
    summary="The team's entrance QR as SVG (host): deep link with the code prefilled",
    response_class=Response,
)
async def team_qr(
    game_id: uuid.UUID,
    country_id: str,
    _: HostPrincipal,
    session: SessionDep,
    settings: SettingsDep,
) -> Response:
    """The card the host opens per team (the room's ask, 2026-12-02): scan and
    you land on the welcome page with THIS team's code already typed."""
    game = await games.get_game(session, game_id)
    player = next((p for p in game.players if p.country_id == country_id), None)
    if player is None or player.join_code is None:
        raise NotFound(f"no seat {country_id} in game {game_id}")
    payload = hall.team_qr_payload(settings.hall_base_url, player.join_code)
    return Response(
        hall.qr_svg(payload),
        media_type="image/svg+xml",
        headers={"Cache-Control": "public, max-age=86400, immutable"},
    )


@router.get("/{game_id}/state", summary="Full game state (host)")
async def state(game_id: uuid.UUID, _: HostPrincipal, session: SessionDep) -> GameState:
    return await games.load_state(session, game_id)


@router.get("/{game_id}/log", summary="Full GameLog for replay and analytics (host)")
async def game_log(game_id: uuid.UUID, _: HostPrincipal, session: SessionDep) -> GameLog:
    return await export.export_log(session, game_id)


@router.get(
    "/{game_id}/export",
    summary="Download the whole game journal as a JSON file (host)",
    response_class=Response,
)
async def game_export(game_id: uuid.UUID, _: HostPrincipal, session: SessionDep) -> Response:
    """The same GameLog as ``/log``, but as a file: the browser saves it.

    Файл журнала — ответ на «если что-то ляжет»: партия уже сохранена,
    это звено достаёт её целиком одним кликом.
    """
    log = await export.export_log(session, game_id)
    return Response(
        log.model_dump_json(indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="game-{game_id}-log.json"'},
    )


@router.get("/{game_id}/replay", summary="Replay the log with the engine; [] = no divergence")
async def game_replay(
    game_id: uuid.UUID, _: HostPrincipal, session: SessionDep
) -> list[Divergence]:
    return await export.replay_game(session, game_id)


@router.post(
    "/{game_id}/rounds/{number}/laugh", status_code=204, summary="Pick the funniest team (host)"
)
async def laugh(
    game_id: uuid.UUID,
    number: int,
    _: HostPrincipal,
    session: SessionDep,
    country_id: str | None = None,
) -> None:
    await rounds.set_laugh_winner(session, game_id, country_id)


@router.post(
    "/{game_id}/event/replace",
    status_code=204,
    summary="Re-draw the round's event card «Другое событие» (host, v2.1)",
)
async def replace_event(game_id: uuid.UUID, _: HostPrincipal, session: SessionDep) -> None:
    await rounds.replace_event_card(session, game_id)


@router.post(
    "/{game_id}/event/choose",
    status_code=204,
    summary="Put a SPECIFIC event card on the table (host, v2.1; null = back to the draw)",
)
async def choose_event(
    game_id: uuid.UUID,
    _: HostPrincipal,
    session: SessionDep,
    body: rounds.EventChoice,
) -> None:
    await rounds.choose_event_card(session, game_id, body.card_id)


@router.post("/{game_id}/rounds/{number}/resolve", summary="Resolve round `number` (host)")
async def resolve(
    game_id: uuid.UUID, number: int, _: HostPrincipal, session: SessionDep
) -> rounds.RoundResult:
    return await rounds.resolve_round(session, game_id, expected_round=number)
