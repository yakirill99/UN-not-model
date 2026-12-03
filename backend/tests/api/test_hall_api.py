"""The hall screen's endpoints (design D7): token-gated, read-only, secretive.

Secrecy contract (SURFACES.md §7/§9, plan §10 p.2):

* the board is opened by the random ``hall_token``, NOT the sequential game id
  (unknown tokens are plain 404s, so enumeration reads nothing);
* ``HallOut`` carries no ``host_code``, no player names, no orders — only
  aggregates; the ``join_code`` is there ON PURPOSE: the screen's whole point
  is the room's live entrance (QR + short code);
* the host sees the token in the game info; a player does not.
"""

from typing import Any

from httpx import AsyncClient


async def _create(client: AsyncClient, **kw: object) -> dict[str, Any]:
    body = {
        "scenario": "equal",
        "seed": 3,
        "bots": [{"country_id": c, "bot": "economist"} for c in ("iran", "dprk")],
    }
    body.update(kw)
    r = await client.post("/api/games", json=body)
    assert r.status_code == 201, r.text
    return r.json()


async def _join(client: AsyncClient, code: str) -> dict[str, Any]:
    r = await client.post("/api/auth/join", json={"code": code})
    assert r.status_code == 200, r.text
    return r.json()


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def test_hall_token_is_host_only(client: AsyncClient) -> None:
    g = await _create(client)
    assert g["hall_token"] and g["hall_token"].startswith("HALL-")

    host = await _join(client, g["host_code"])
    usa_code = next(p["join_code"] for p in g["players"] if p["country_id"] == "usa")
    usa = await _join(client, usa_code)

    info_host = (await client.get(f"/api/games/{g['id']}", headers=_bearer(host["token"]))).json()
    assert info_host["hall_token"] == g["hall_token"]
    info_player = (await client.get(f"/api/games/{g['id']}", headers=_bearer(usa["token"]))).json()
    assert info_player["hall_token"] is None


async def test_board_is_secretive_and_read_only(client: AsyncClient) -> None:
    g = await _create(client)
    token = g["hall_token"]

    r = await client.get(f"/api/hall/{token}")
    assert r.status_code == 200, r.text
    board = r.json()
    # the board's own shape: aggregates only
    assert board["round"] == 1 and board["rounds_total"]
    assert board["ecology"] == 100  # the world starts whole
    assert len(board["countries"]) == 5
    for c in board["countries"]:
        assert set(c) == {"id", "name", "life", "budget"}
        assert c["life"] >= 0 and c["budget"] >= 0
    # secrecy: no host code, no personal names/players block, no orders
    assert "host_code" not in board and "players" not in board and "orders" not in board
    assert board["title"] == g["title"]
    # the join code is there ON PURPOSE (SURFACES §7: the live entrance)
    join_codes = {p["join_code"] for p in g["players"] if p["kind"] != "bot"}
    assert board["join_code"] in join_codes

    # read-only and never cached
    assert r.headers["cache-control"] == "no-store"
    assert "etag" in r.headers


async def test_unknown_token_is_a_404_not_an_error(client: AsyncClient) -> None:
    # Enumeration reads nothing: unknown tokens are plain 404s.
    r = await client.get("/api/hall/HALL-UNKNOWN1A2B3C")
    assert r.status_code == 404
    r = await client.get("/api/hall/HALL-UNKNOWN1A2B3C/qr.svg")
    assert r.status_code == 404


async def test_qr_is_svg_pointing_at_the_site_not_the_token(client: AsyncClient) -> None:
    """QR = «просто сайт, велком»: участник сканирует и вводит свой код."""
    g = await _create(client)
    token = g["hall_token"]

    r = await client.get(f"/api/hall/{token}/qr.svg")
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("image/svg+xml")
    assert "immutable" in r.headers["cache-control"]
    # The payload must not embed the hall token — and no one else's join code.
    body = r.text
    assert "HALL" not in body and token not in body
    assert g["hall_token"] not in body


def test_default_hall_base_url_is_the_customers_domain() -> None:
    """Дефолт — домен стенда заказчика: QR работает без правки .env.prod."""
    from arena.settings import Settings

    assert Settings().hall_base_url == "https://world-arena.a.2na.am"
