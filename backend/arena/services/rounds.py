"""Round lifecycle: what a country sees and may do, order submission, round resolution.

``resolve_round`` is the one place where the engine changes persisted state. It runs
in a single transaction with the game row locked (``SELECT ... FOR UPDATE`` on
Postgres), so two simultaneous "resolve" clicks produce one resolution: the second
caller finds the round already resolved and gets a Conflict.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from arena.agents.bots import bot_seed, make_bot
from arena.db.models import Event as EventRow
from arena.db.models import Game, Order, Player, Round, StateSnapshot
from arena.engine.actions import ActionSpace, OrderError, legal_actions, validate
from arena.engine.event_cards import pick_event_card
from arena.engine.events import Event, dump_events, load_events
from arena.engine.observe import EventCardView, Observation, observe
from arena.engine.orders import CountryOrders, HostInput, OrderBook
from arena.engine.pipeline import resolve_round as engine_resolve
from arena.engine.rules import EventCard, RuleSet
from arena.engine.state import STATE_SCHEMA_VERSION, GameState, score_of
from arena.services.errors import Conflict, InvalidInput, NotFound
from arena.services.games import get_game, load_state, rules_of


class OrdersRejected(InvalidInput):
    def __init__(self, errors: list[OrderError]) -> None:
        super().__init__("orders rejected")
        self.errors = errors


class RoundStatus(BaseModel):
    round: int
    phase: str
    status: str
    submitted: dict[str, bool]  # country -> has submitted (bots always True)
    laugh_winner: str | None
    # v2.1 (GAME_RULES_2.md 8): the round's card, public to the whole room —
    # the host panel shows it with the «Другое событие» button next to it.
    event: EventCardView | None = None
    # v2.1 (репорт 2026-12-08): the whole deck for the host's manual picker —
    # the panel builds a «Событие вручную» menu from it. Games without the
    # deck (v1, v2.0) send an empty list and no picker.
    deck: list[EventCardView] = []
    # The host's current manual pick (None = automatic draw): the select shows it.
    event_choice: str | None = None


class RoundResult(BaseModel):
    round: int
    events: int
    next_round: int | None
    finished: bool
    standings: list[tuple[str, int]]


class EventChoice(BaseModel):
    """The body of «Событие вручную»: a deck id, or null for the automatic draw."""

    card_id: str | None = None


# --- reads --------------------------------------------------------------------


async def get_action_space(
    session: AsyncSession, game_id: uuid.UUID, country_id: str
) -> ActionSpace:
    game = await get_game(session, game_id)
    state = await load_state(session, game_id)
    _check_country(state, country_id)
    rules = rules_of(game)
    card, _ = await _round_card(session, game, rules)
    return legal_actions(state, country_id, rules, event_card=card)


async def get_observation(
    session: AsyncSession, game_id: uuid.UUID, country_id: str
) -> Observation:
    game = await get_game(session, game_id)
    state = await load_state(session, game_id)
    _check_country(state, country_id)
    rules = rules_of(game)
    news = await load_round_events(session, game_id, game.current_round - 1)
    card, replaced = await _round_card(session, game, rules)
    return observe(
        state,
        country_id,
        news,
        rules=rules,
        event_card=card,
        event_replaced=replaced,
    )


async def load_round_events(
    session: AsyncSession, game_id: uuid.UUID, round_number: int
) -> list[Event]:
    if round_number < 1:
        return []
    rows = (
        await session.execute(
            select(EventRow)
            .where(EventRow.game_id == game_id, EventRow.round_number == round_number)
            .order_by(EventRow.seq)
        )
    ).scalars()
    return list(load_events([r.payload for r in rows]))


async def get_round_status(session: AsyncSession, game_id: uuid.UUID) -> RoundStatus:
    game = await get_game(session, game_id)
    rnd = await _current_round(session, game)
    submitted = {
        o.country_id
        for o in (
            await session.execute(
                select(Order).where(
                    Order.game_id == game_id, Order.round_number == game.current_round
                )
            )
        ).scalars()
    }
    rules = rules_of(game)
    card, replaced = await _round_card(session, game, rules, rnd)
    return RoundStatus(
        round=game.current_round,
        phase=game.phase,
        status=game.status,
        submitted={
            p.country_id: p.kind != "human" or p.country_id in submitted for p in game.players
        },
        laugh_winner=rnd.laugh_winner,
        event=_card_view(card, replaced),
        deck=[
            EventCardView(id=c.id, emoji=c.emoji, title=c.title, description=c.description)
            for c in (rules.params.events.deck if rules.params.events else [])
        ],
        event_choice=rnd.event_choice,
    )


# --- writes -------------------------------------------------------------------


async def submit_orders(
    session: AsyncSession, game_id: uuid.UUID, country_id: str, orders: CountryOrders
) -> list[OrderError]:
    """Validate against the ActionSpace and store; a resubmission replaces the previous one."""
    game = await get_game(session, game_id)
    if game.phase != "orders":
        raise Conflict(f"orders are closed: game is in phase {game.phase!r}")
    player = next((p for p in game.players if p.country_id == country_id), None)
    if player is None:
        raise NotFound(f"no country {country_id!r} in this game")
    if player.kind != "human":
        raise Conflict(f"{country_id} is controlled by a {player.kind}")
    state = await load_state(session, game_id)
    rules = rules_of(game)
    card, _ = await _round_card(session, game, rules)
    errors = validate(orders, legal_actions(state, country_id, rules, event_card=card))
    if errors:
        raise OrdersRejected(errors)
    row = (
        await session.execute(
            select(Order).where(
                Order.game_id == game_id,
                Order.round_number == game.current_round,
                Order.country_id == country_id,
            )
        )
    ).scalar_one_or_none()
    payload = orders.model_dump(mode="json")
    if row is None:
        session.add(
            Order(
                game_id=game_id,
                round_number=game.current_round,
                country_id=country_id,
                payload=payload,
            )
        )
    else:
        row.payload = payload
        row.submitted_at = datetime.now(UTC)
    await session.commit()
    return []


async def set_laugh_winner(
    session: AsyncSession, game_id: uuid.UUID, country_id: str | None
) -> None:
    game = await get_game(session, game_id)
    if country_id is not None and country_id not in {p.country_id for p in game.players}:
        raise NotFound(f"no country {country_id!r} in this game")
    rnd = await _current_round(session, game)
    rnd.laugh_winner = country_id
    await session.commit()


async def replace_event_card(session: AsyncSession, game_id: uuid.UUID) -> None:
    """The host pressed «Другое событие» (v2.1, GAME_RULES_2.md 8): the round's
    card re-draws from its own RNG stream, publicly, while the orders are open.

    One-way and idempotent: a re-draw is a host decision the room has already
    seen, so there is no un-replace. The replacement rides into the engine with
    the host input at resolution time, and the journal's reveal records it.
    """
    game = await get_game(session, game_id)
    if game.phase != "orders":
        raise Conflict(f"the card is fixed: game is in phase {game.phase!r}")
    rules = rules_of(game)
    if rules.params.events is None:
        raise InvalidInput(f"rules {rules.version} have no event deck")
    rnd = await _current_round(session, game)
    if rnd.status != "open":
        raise Conflict(f"round {rnd.number} is not open")
    rnd.event_replaced = True
    await session.commit()


async def choose_event_card(session: AsyncSession, game_id: uuid.UUID, card_id: str | None) -> None:
    """The host picked a SPECIFIC card («Событие вручную», репорт 2026-12-08).

    ``card_id`` must be in the deck; ``None`` returns the round to the automatic
    draw. Unlike the one-way re-draw this is freely changeable until the round
    resolves — the room just re-plans under the card now on the table.
    """
    game = await get_game(session, game_id)
    if game.phase != "orders":
        raise Conflict(f"the card is fixed: game is in phase {game.phase!r}")
    rules = rules_of(game)
    if rules.params.events is None:
        raise InvalidInput(f"rules {rules.version} have no event deck")
    if card_id is not None and card_id not in {c.id for c in rules.params.events.deck}:
        raise NotFound(f"card {card_id!r} is not in the deck of rules {rules.version}")
    rnd = await _current_round(session, game)
    if rnd.status != "open":
        raise Conflict(f"round {rnd.number} is not open")
    rnd.event_choice = card_id
    await session.commit()


async def resolve_round(
    session: AsyncSession, game_id: uuid.UUID, expected_round: int | None = None
) -> RoundResult:
    """Resolve the current round atomically.

    ``expected_round`` is the round the caller believes is open (the one the host sees
    on screen). If the game has already moved on - a second click, a retried request,
    a concurrent host tab - the call fails with Conflict instead of resolving the next
    round. Concurrent calls queue on the game row lock, so the check is exact.
    """
    # Lock the game row for the whole transaction (no-op on SQLite, real lock on Postgres).
    game = (
        await session.execute(select(Game).where(Game.id == game_id).with_for_update())
    ).scalar_one_or_none()
    if game is None:
        raise NotFound(f"game {game_id} not found")
    if game.phase == "done":
        raise Conflict("game is finished")
    if expected_round is not None and expected_round != game.current_round:
        raise Conflict(
            f"round {expected_round} is already resolved; current round is {game.current_round}"
        )
    rnd = await _current_round(session, game)
    if rnd.status == "resolved":
        raise Conflict(f"round {rnd.number} is already resolved")
    rules = rules_of(game)
    state = await load_state(session, game_id, round_number=game.current_round - 1)
    players = (
        (await session.execute(select(Player).where(Player.game_id == game_id))).scalars().all()
    )
    orders = await _collect_orders(session, game, state, players, rules)
    orders = orders.model_copy(
        update={
            "host": HostInput(
                laugh_winner=rnd.laugh_winner,
                event_replaced=rnd.event_replaced,
                event_choice=rnd.event_choice,
            )
        }
    )
    # Persist the bots' orders too: the journal must let anyone replay the game exactly.
    for p in players:
        if p.kind != "human" and p.country_id in orders.orders:
            session.add(
                Order(
                    game_id=game_id,
                    round_number=rnd.number,
                    country_id=p.country_id,
                    payload=orders.orders[p.country_id].model_dump(mode="json"),
                )
            )

    game.phase = "resolving"
    rnd.status = "resolving"
    await session.flush()

    # v2 (GAME_RULES_2.md 6): the «Расследование удара» resolution answers
    # from the previous round's own record — the service owns the history.
    prev_events = await load_round_events(session, game_id, game.current_round - 1)
    ctx_prev = [e.model_dump(mode="json") for e in prev_events]
    new_state, events = engine_resolve(state, orders, rules, game.seed, ctx_prev)

    session.add_all(
        EventRow(
            game_id=game_id,
            round_number=rnd.number,
            seq=i,
            type=e["type"],
            schema_version=e["schema_version"],
            actor=e.get("actor"),
            target=e.get("target"),
            payload=e,
        )
        for i, e in enumerate(dump_events(events))
    )
    session.add(
        StateSnapshot(
            game_id=game_id,
            round_number=rnd.number,
            state_schema_version=STATE_SCHEMA_VERSION,
            state=new_state.model_dump(mode="json"),
        )
    )
    rnd.status = "resolved"
    rnd.resolved_at = datetime.now(UTC)
    finished = rnd.number >= rules.params.rounds
    if finished:
        game.status, game.phase = "finished", "done"
        next_round = None
    else:
        game.status, game.phase = "running", "orders"
        game.current_round = rnd.number + 1
        session.add(Round(game_id=game_id, number=game.current_round))
        next_round = game.current_round
    await session.commit()
    # The same score the GameLog uses: average life in v1, итоговый счёт in v2.
    major = int(rules.version.split(".")[0])
    standings = sorted(
        ((c.id, score_of(c, major)) for c in new_state.countries), key=lambda x: -x[1]
    )
    return RoundResult(
        round=rnd.number,
        events=len(events),
        next_round=next_round,
        finished=finished,
        standings=standings,
    )


# --- helpers ------------------------------------------------------------------


def _check_country(state: GameState, country_id: str) -> None:
    try:
        state.country(country_id)
    except KeyError:
        raise NotFound(f"no country {country_id!r} in this game") from None


async def _current_round(session: AsyncSession, game: Game) -> Round:
    rnd = (
        await session.execute(
            select(Round).where(Round.game_id == game.id, Round.number == game.current_round)
        )
    ).scalar_one_or_none()
    if rnd is None:
        raise NotFound(f"round {game.current_round} of game {game.id} not found")
    return rnd


async def _collect_orders(
    session: AsyncSession,
    game: Game,
    state: GameState,
    players: Sequence[Player],
    rules: object,
) -> OrderBook:
    """Human orders from the database; bot orders from the bot, given the same views."""
    assert isinstance(rules, RuleSet)
    card, replaced = await _round_card(session, game, rules)
    stored = {
        o.country_id: CountryOrders.model_validate(o.payload)
        for o in (
            await session.execute(
                select(Order).where(
                    Order.game_id == game.id, Order.round_number == game.current_round
                )
            )
        ).scalars()
    }
    news = await load_round_events(session, game.id, game.current_round - 1)
    book: dict[str, CountryOrders] = {}
    for i, p in enumerate(sorted(players, key=lambda p: p.country_id)):
        if p.kind == "human":
            if p.country_id in stored:
                book[p.country_id] = stored[p.country_id]
        elif p.kind == "bot":
            # Bots are re-created every round from the persisted config: they keep no memory
            # between HTTP requests (Avenger's grudges reset each round - accepted for v1.0).
            bot = make_bot(
                str(p.agent_config.get("bot", "idle")),
                seed=bot_seed(game.seed, game.current_round, i),
            )
            obs = observe(
                state,
                p.country_id,
                news,
                rules=rules,
                event_card=card,
                event_replaced=replaced,
            )
            book[p.country_id] = bot.act(
                obs, legal_actions(state, p.country_id, rules, event_card=card)
            )
    return OrderBook(orders=book)


async def _round_card(
    session: AsyncSession, game: Game, rules: RuleSet, rnd: Round | None = None
) -> tuple[EventCard | None, bool]:
    """The round's card as the room sees it right now, with the replacement flag.

    The host's manual pick («Событие вручную», репорт 2026-12-08) overrides both
    RNG streams; then the replacement re-draw; then the base draw. The pick is
    deterministic in (seed, round) — the same function the engine runs at
    resolution time; the flag comes from the round row (fetched when the caller
    does not already hold it). ``None`` when the rules have no deck: v1 and v2.0
    games.
    """
    if rules.params.events is None:
        return None, False
    if rnd is None:
        rnd = await _current_round(session, game)
    card = pick_event_card(
        rules, game.seed, game.current_round, replaced=rnd.event_replaced, chosen=rnd.event_choice
    )
    return card, rnd.event_replaced or rnd.event_choice is not None


def _card_view(card: EventCard | None, replaced: bool) -> EventCardView | None:
    if card is None:
        return None
    return EventCardView(
        id=card.id,
        emoji=card.emoji,
        title=card.title,
        description=card.description,
        replaced=replaced,
    )
