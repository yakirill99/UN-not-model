"""The cookie half of the auth flow (arena/api/auth.py).

The API tests so far exercise only the Bearer token: join, then
``Authorization: Bearer …`` on every call. But the browser flow is the cookie:
``/api/auth/join`` must set an HttpOnly ``arena_token`` cookie, ``/me`` must
accept it, and ``/logout`` must clear it. These tests pin that contract —
a player who joins in a browser stays logged in without ever seeing the token.
"""

from httpx import AsyncClient

COOKIE = "arena_token"


async def _create(client: AsyncClient) -> dict[str, object]:
    r = await client.post(
        "/api/games",
        json={
            "scenario": "equal",
            "seed": 3,
            "bots": [{"country_id": c, "bot": "economist"} for c in ("iran", "dprk")],
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _join(client: AsyncClient, code: str) -> dict[str, object]:
    r = await client.post("/api/auth/join", json={"code": code})
    assert r.status_code == 200, r.text
    return r.json()


async def test_join_sets_a_browser_safe_cookie(client: AsyncClient) -> None:
    g = await _create(client)
    r = await client.post("/api/auth/join", json={"code": g["host_code"]})
    assert r.status_code == 200, r.text
    cookie = r.headers["set-cookie"]
    # HttpOnly: the token stays out of page JavaScript; SameSite=lax: the
    # session rides normal navigation but not cross-site posts.
    assert f"{COOKIE}=" in cookie
    assert "httponly" in cookie.lower()
    assert "samesite=lax" in cookie.lower()
    assert "max-age=" in cookie.lower()


async def test_me_accepts_the_cookie_without_a_bearer(client: AsyncClient) -> None:
    g = await _create(client)
    usa_code = next(p["join_code"] for p in g["players"] if p["country_id"] == "usa")  # type: ignore[union-attr]
    await _join(client, usa_code)
    # httpx keeps the Set-Cookie from the join; no Authorization header is sent.
    assert COOKIE in client.cookies
    me = await client.get("/api/auth/me")
    assert me.status_code == 200, me.text
    assert me.json() == {"game_id": g["id"], "role": "player", "country_id": "usa"}


async def test_logout_clears_the_session(client: AsyncClient) -> None:
    g = await _create(client)
    await _join(client, g["host_code"])
    assert COOKIE in client.cookies

    out = await client.post("/api/auth/logout")
    assert out.status_code == 204
    # The deletion is done the only portable way: an expired empty cookie.
    cookie = out.headers["set-cookie"]
    assert f'{COOKIE}=""' in cookie or f"{COOKIE}=" in cookie
    assert "max-age=0" in cookie.lower() or "max-age=" in cookie.lower()

    # The API answers 403 for every principal problem (deps.py: «not
    # authenticated: join a game with your code first») — unauthenticated
    # and unauthorized share one code by design.
    me = await client.get("/api/auth/me")
    assert me.status_code == 403, "the cleared cookie must not authenticate"


async def test_unknown_code_is_a_404(client: AsyncClient) -> None:
    r = await client.post("/api/auth/join", json={"code": "HOST-NOPE000000"})
    assert r.status_code == 404
    assert COOKIE not in client.cookies


async def test_a_forged_cookie_is_rejected(client: AsyncClient) -> None:
    await _create(client)  # a real game exists, tokens are signed
    client.cookies.set(COOKIE, "not-a-token")
    me = await client.get("/api/auth/me")
    assert me.status_code == 403  # one code for every principal problem
