"""The whole-stack request journal (репорт 2026-12-08, п.5): counters the host
can read and download without shell access."""

from __future__ import annotations

import json
from typing import Any

from httpx import AsyncClient

from arena.services import observability


async def _create(client: AsyncClient, **kw: object) -> dict[str, Any]:
    body = {"scenario": "equal", "seed": 3, "bots": []}
    body.update(kw)
    r = await client.post("/api/games", json=body)  # type: ignore[arg-type]
    assert r.status_code == 201, r.text
    return r.json()  # type: ignore[no-any-return]


async def _join(client: AsyncClient, code: str) -> dict[str, Any]:
    r = await client.post("/api/auth/join", json={"code": code})
    assert r.status_code == 200, r.text
    return r.json()  # type: ignore[no-any-return]


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


# --- the registry ---------------------------------------------------------------


def test_record_counts_and_keeps_a_ring() -> None:
    observability.reset()
    observability.record("/api/games", "POST", 201, 12.3)
    observability.record("/api/games/{game_id}", "GET", 200, 5.0, game_id="abc")
    observability.record("/api/games/{game_id}/orders", "PUT", 500, 99.0)
    snap = observability.snapshot()
    assert snap["requests_total"] == 3
    assert snap["errors_total"] == 1
    assert snap["by_route"]["GET /api/games/{game_id}"] == 1
    recent = snap["recent"]
    assert isinstance(recent, list) and len(recent) == 3
    assert recent[0]["route"] == "/api/games/{game_id}/orders"  # newest first
    assert recent[1]["game_id"] == "abc"


def test_ring_is_bounded_totals_are_not() -> None:
    observability.reset()
    for _ in range(observability.JOURNAL_LIMIT + 50):
        observability.record("/api/ping", "GET", 200, 0.1)
    snap = observability.snapshot()
    assert snap["requests_total"] == observability.JOURNAL_LIMIT + 50
    assert len(snap["recent"]) == observability.JOURNAL_LIMIT  # the ring forgot the head


def test_journal_text_carries_counters_and_lines() -> None:
    observability.reset()
    observability.record("/api/games", "POST", 201, 1.0)
    text = observability.journal_text()
    assert "requests_total=1" in text and "# world-arena request journal" in text
    assert "POST\t/api/games\t201" in text


# --- through the HTTP app -------------------------------------------------------


async def test_host_sees_counters_after_real_requests(client: AsyncClient) -> None:
    observability.reset()
    g = await _create(client)
    host = await _join(client, g["host_code"])
    r = await client.get("/api/host/observability", headers=_bearer(host["token"]))
    assert r.status_code == 200, r.text
    data = r.json()
    # The current read is recorded AFTER its response, so at snapshot time the
    # count covers the create and the join only.
    assert data["requests_total"] >= 2
    assert data["errors_total"] == 0
    routes = " ".join(data["by_route"])
    assert "/api/games" in routes and "/api/auth/join" in routes


async def test_player_is_403_on_the_journal(client: AsyncClient) -> None:
    g = await _create(client)
    code = next(p["join_code"] for p in g["players"] if p["kind"] != "bot")
    usa = await _join(client, code)
    r = await client.get("/api/host/observability", headers=_bearer(usa["token"]))
    assert r.status_code == 403
    r = await client.get("/api/host/observability/download", headers=_bearer(usa["token"]))
    assert r.status_code == 403


async def test_download_is_a_text_attachment(client: AsyncClient) -> None:
    observability.reset()
    g = await _create(client)
    host = await _join(client, g["host_code"])
    r = await client.get("/api/host/observability/download", headers=_bearer(host["token"]))
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/plain")
    assert "attachment" in r.headers["content-disposition"]
    assert "requests_total=" in r.text


async def test_requests_carry_the_game_id(client: AsyncClient) -> None:
    observability.reset()
    g = await _create(client)
    host = await _join(client, g["host_code"])
    await client.get(f"/api/games/{g['id']}", headers=_bearer(host["token"]))
    snap = observability.snapshot()
    entry = next(
        e for e in snap["recent"] if e["method"] == "GET" and e["game_id"] == g["id"]
    )
    assert "{game_id}" in entry["route"]  # the TEMPLATE, not the raw uuid
    # no credentials ever land in the journal: only routes and statuses
    blob = json.dumps(snap)
    assert host["token"] not in blob and g["host_code"] not in blob
