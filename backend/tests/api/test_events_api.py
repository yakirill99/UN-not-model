"""The event deck through the HTTP API: the card before the orders, the host's veto.

The card the room plans under must equal the card the engine applies: both come
from ``pick_event_card(seed, round)`` — the tests compare the API's payload with
the same function the resolver runs.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from httpx import AsyncClient

from arena.engine.event_cards import pick_event_card
from arena.engine.rules import load_rules

RULES_DIR = Path(__file__).resolve().parents[3] / "rules"
V21 = load_rules("v2.1", RULES_DIR)


async def _create(client: AsyncClient, **kw: object) -> dict[str, Any]:
    body = {"scenario": "equal", "seed": 3, "bots": []}
    body.update(kw)
    r = await client.post("/api/games", json=body)
    assert r.status_code == 201, r.text
    data: dict[str, Any] = r.json()
    return data


async def _join(client: AsyncClient, code: str) -> dict[str, Any]:
    r = await client.post("/api/auth/join", json={"code": code})
    assert r.status_code == 200, r.text
    data: dict[str, Any] = r.json()
    return data


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def test_card_is_visible_before_the_orders(client: AsyncClient) -> None:
    g = await _create(client, rules="v2.1")
    assert g["rules_version"] == "2.1.0"
    code = next(p["join_code"] for p in g["players"] if p["country_id"] == "usa")
    usa = await _join(client, code)
    U = _bearer(usa["token"])

    expected = pick_event_card(V21, 3, 1)
    assert expected is not None
    obs = (await client.get(f"/api/games/{g['id']}/observation", headers=U)).json()
    assert obs["event"]["id"] == expected.id
    assert obs["event"]["title"] == expected.title and obs["event"]["replaced"] is False
    status = (await client.get(f"/api/games/{g['id']}/round", headers=U)).json()
    assert status["event"]["id"] == expected.id


async def test_v20_game_has_no_card(client: AsyncClient) -> None:
    g = await _create(client, rules="v2.0")
    code = next(p["join_code"] for p in g["players"] if p["country_id"] == "usa")
    usa = await _join(client, code)
    obs = (
        await client.get(f"/api/games/{g['id']}/observation", headers=_bearer(usa["token"]))
    ).json()
    assert obs["event"] is None
    host = await _join(client, g["host_code"])
    r = await client.post(f"/api/games/{g['id']}/event/replace", headers=_bearer(host["token"]))
    assert r.status_code == 422  # no deck, no veto


async def test_host_replaces_the_card_and_the_journal_records_it(client: AsyncClient) -> None:
    g = await _create(client, rules="v2.1", seed=3)
    code = next(p["join_code"] for p in g["players"] if p["country_id"] == "usa")
    usa = await _join(client, code)
    U = _bearer(usa["token"])
    host = await _join(client, g["host_code"])
    H = _bearer(host["token"])

    # A player cannot veto; the host can, and the room sees the new card at once.
    r = await client.post(f"/api/games/{g['id']}/event/replace", headers=U)
    assert r.status_code == 403
    r = await client.post(f"/api/games/{g['id']}/event/replace", headers=H)
    assert r.status_code == 204, r.text
    expected = pick_event_card(V21, 3, 1, replaced=True)
    assert expected is not None
    obs = (await client.get(f"/api/games/{g['id']}/observation", headers=U)).json()
    assert (obs["event"]["id"], obs["event"]["replaced"]) == (expected.id, True)

    # The resolver applies exactly the re-drawn card; the journal says so.
    r = await client.post(f"/api/games/{g['id']}/rounds/1/resolve", headers=H)
    assert r.status_code == 200, r.text
    events = (
        await client.get(f"/api/games/{g['id']}/events", params={"round": 1}, headers=U)
    ).json()
    reveals = [e for e in events if e["type"] == "event_card_revealed"]
    assert len(reveals) == 1 and reveals[0]["card_id"] == expected.id
    assert reveals[0]["replaced"] is True
    assert any(e["type"] == "event_card_effect" for e in events)


async def test_host_picks_a_specific_card_and_the_room_plans_under_it(client: AsyncClient) -> None:
    g = await _create(client, rules="v2.1", seed=3)
    code = next(p["join_code"] for p in g["players"] if p["country_id"] == "usa")
    usa = await _join(client, code)
    U = _bearer(usa["token"])
    host = await _join(client, g["host_code"])
    H = _bearer(host["token"])
    base = pick_event_card(V21, 3, 1)
    assert base is not None

    # The round status carries the whole deck for the host's manual picker.
    status = (await client.get(f"/api/games/{g['id']}/round", headers=H)).json()
    deck_ids = [c["id"] for c in status["deck"]]
    assert "pandemic" in deck_ids and len(deck_ids) >= 10

    # A player cannot pick; an unknown card is a 404; the host can.
    r = await client.post(
        f"/api/games/{g['id']}/event/choose", json={"card_id": "pandemic"}, headers=U
    )
    assert r.status_code == 403
    r = await client.post(
        f"/api/games/{g['id']}/event/choose", json={"card_id": "nope"}, headers=H
    )
    assert r.status_code == 404
    r = await client.post(
        f"/api/games/{g['id']}/event/choose", json={"card_id": "pandemic"}, headers=H
    )
    assert r.status_code == 204, r.text

    expected = pick_event_card(V21, 3, 1, chosen="pandemic")
    assert expected is not None
    obs = (await client.get(f"/api/games/{g['id']}/observation", headers=U)).json()
    assert (obs["event"]["id"], obs["event"]["replaced"]) == ("pandemic", True)

    # A chosen card may be traded for another, and cleared back to the draw.
    r = await client.post(
        f"/api/games/{g['id']}/event/choose", json={"card_id": "olympic_games"}, headers=H
    )
    assert r.status_code == 204
    obs = (await client.get(f"/api/games/{g['id']}/observation", headers=U)).json()
    assert obs["event"]["id"] == "olympic_games"
    r = await client.post(f"/api/games/{g['id']}/event/choose", json={"card_id": None}, headers=H)
    assert r.status_code == 204
    obs = (await client.get(f"/api/games/{g['id']}/observation", headers=U)).json()
    assert (obs["event"]["id"], obs["event"]["replaced"]) == (base.id, False)

    # The resolver applies exactly the card the host left on the table.
    r = await client.post(
        f"/api/games/{g['id']}/event/choose", json={"card_id": "pandemic"}, headers=H
    )
    assert r.status_code == 204
    r = await client.post(f"/api/games/{g['id']}/rounds/1/resolve", headers=H)
    assert r.status_code == 200, r.text
    events = (
        await client.get(f"/api/games/{g['id']}/events", params={"round": 1}, headers=U)
    ).json()
    reveals = [e for e in events if e["type"] == "event_card_revealed"]
    assert len(reveals) == 1 and reveals[0]["card_id"] == "pandemic"
