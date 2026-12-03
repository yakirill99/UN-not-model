"""Creating a world40 game over the API: 40 seats, 40 join codes (правила 2.1).

The scenario-file tests live in tests/test_world40.py; these go through the
real FastAPI app because the number of player slots is what the host UI shows
and hands out — the create response must open all 40 seats at once.
"""

from httpx import AsyncClient

from arena.engine.scenario import MAX_COUNTRIES


async def test_creating_a_world40_game_opens_forty_player_slots(
    client: AsyncClient,
) -> None:
    r = await client.post(
        "/api/games",
        json={
            "rules": "v2.0",
            "title": "Турнир выходного дня",
            "scenario": "world40",
            "seed": 1,
            "mode": "live",
            "bots": [
                {"country_id": "russia", "bot": "ecologist"},
                {"country_id": "dprk", "bot": "aggressor"},
            ],
        },
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["scenario_id"] == "world40"
    assert len(body["players"]) == MAX_COUNTRIES
    codes = [p["join_code"] for p in body["players"]]
    assert all(codes), "every country gets a join code"
    assert len(set(codes)) == len(codes), "codes must be unique per seat"
    joined = {p["country_id"] for p in body["players"] if p["joined"]}
    assert joined == {"russia", "dprk"}, "боты занимают свои страны сразу"


async def test_world40_join_code_opens_a_player_session(client: AsyncClient) -> None:
    """The 38th seat of the tournament works exactly like the first."""
    r = await client.post(
        "/api/games",
        json={"rules": "v2.0", "scenario": "world40", "seed": 2, "mode": "live", "bots": []},
    )
    body = r.json()
    seat = next(p for p in body["players"] if p["country_id"] == "romania")
    me = await client.post("/api/auth/join", json={"code": seat["join_code"]})
    assert me.status_code == 200, me.text
    # The session's identity (the cookie's /me view) is the seat's country.
    who = await client.get("/api/auth/me")
    assert who.status_code == 200, who.text
    assert who.json()["country_id"] == "romania"
