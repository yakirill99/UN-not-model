"""The host's «сколько игроков» submenu over the API (правила 2.1).

``POST /api/games/preview`` proposes a regional split for N seats; the host
edits it and submits ``country_ids`` to create the game. These tests pin the
whole round trip: proportionality, determinism, manual edits, and the errors
a submenu can produce.
"""

from httpx import AsyncClient

from arena.services.games import _allocate_by_region


async def test_preview_proposes_a_proportional_regional_split(client: AsyncClient) -> None:
    r = await client.post("/api/games/preview", json={"scenario": "world40", "country_count": 10})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["count"] == 10
    assert len(body["slots"]) == 10
    assert sum(body["by_region"].values()) == 10
    # 19/40 Европы -> 4-5 мест из 10; 1/40 Океании -> 0-1. Точность в целых
    # местах, поэтому проверяем диапазон, не одно конкретное.
    assert 4 <= body["by_region"].get("europe", 0) <= 5
    assert 2 <= body["by_region"].get("asia", 0) <= 4
    # Пул — ровно оставшиеся 30 стран, из него ведущий меняет слоты.
    assert len(body["pool"]) == 30
    slot_ids = {s["country_id"] for s in body["slots"]}
    pool_ids = {s["country_id"] for s in body["pool"]}
    assert not slot_ids & pool_ids


async def test_preview_is_seeded_and_the_game_creates_the_same_roster(
    client: AsyncClient,
) -> None:
    """Same seed → same proposal → the created game seats exactly it."""
    req = {"scenario": "world40", "country_count": 10, "seed": 7}
    first = (await client.post("/api/games/preview", json=req)).json()
    second = (await client.post("/api/games/preview", json=req)).json()
    assert first["slots"] == second["slots"]
    other = (await client.post("/api/games/preview", json={**req, "seed": 8})).json()
    assert other["slots"] != first["slots"] or other["pool"] != first["pool"]

    r = await client.post(
        "/api/games",
        json={
            "rules": "v2.0",
            "scenario": "world40",
            "seed": 7,
            "country_count": 10,
            "mode": "live",
            "bots": [],
        },
    )
    assert r.status_code == 201, r.text
    created = {p["country_id"] for p in r.json()["players"]}
    proposed = {s["country_id"] for s in first["slots"]}
    assert created == proposed


async def test_create_with_country_ids_seats_the_hosts_edited_roster(
    client: AsyncClient,
) -> None:
    """«Поменять страну вручную, удалить, добавить» — явный список побеждает."""
    r = await client.post(
        "/api/games",
        json={
            "rules": "v2.0",
            "scenario": "world40",
            "seed": 1,
            "country_ids": ["usa", "russia", "brazil", "nigeria", "australia"],
            "mode": "live",
            "bots": [{"country_id": "russia", "bot": "economist"}],
        },
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert [p["country_id"] for p in body["players"]] == [
        "australia",
        "brazil",
        "nigeria",
        "russia",
        "usa",
    ], "игроки отсортированы по стране, как и везде в GameInfo"
    bot = next(p for p in body["players"] if p["country_id"] == "russia")
    human = next(p for p in body["players"] if p["country_id"] == "usa")
    assert bot["kind"] == "bot" and bot["joined"]
    assert human["kind"] == "human" and not human["joined"]


async def test_create_rejects_bots_outside_the_roster(client: AsyncClient) -> None:
    """Бот можно посадить только на страну из ростера — иначе «фантомный» игрок."""
    r = await client.post(
        "/api/games",
        json={
            "rules": "v2.0",
            "scenario": "world40",
            "country_ids": ["usa", "russia", "brazil", "nigeria", "australia"],
            "bots": [{"country_id": "china", "bot": "economist"}],
        },
    )
    assert r.status_code == 422, r.text
    assert "outside the roster" in r.json()["detail"]


async def test_create_rejects_conflicting_and_broken_rosters(client: AsyncClient) -> None:
    both = await client.post(
        "/api/games",
        json={
            "scenario": "world40",
            "rules": "v2.0",
            "country_count": 10,
            "country_ids": ["usa", "russia", "brazil"],
        },
    )
    assert both.status_code == 422
    assert "not both" in both.json()["detail"]

    unknown = await client.post(
        "/api/games",
        json={"scenario": "world40", "rules": "v2.0", "country_ids": ["usa", "atlantis"]},
    )
    assert unknown.status_code == 422
    assert "atlantis" in unknown.json()["detail"]

    dup = await client.post(
        "/api/games",
        json={"scenario": "world40", "rules": "v2.0", "country_ids": ["usa", "usa", "russia"]},
    )
    assert dup.status_code == 422
    assert "duplicate" in dup.json()["detail"]

    tiny = await client.post(
        "/api/games", json={"scenario": "world40", "rules": "v2.0", "country_count": 1}
    )
    assert tiny.status_code == 422, "минимум — два места, иначе игра-монолог"

    huge = await client.post(
        "/api/games", json={"scenario": "world40", "rules": "v2.0", "country_count": 41}
    )
    assert huge.status_code == 422


async def test_preview_over_a_small_scenario_folds_into_world(client: AsyncClient) -> None:
    """smolny не размечен по регионам — все страны в «world», выбор корректен."""
    r = await client.post("/api/games/preview", json={"scenario": "smolny", "country_count": 3})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["by_region"] == {"world": 3}
    assert len(body["pool"]) == 2


async def test_preview_unknown_scenario_is_a_400(client: AsyncClient) -> None:
    r = await client.post("/api/games/preview", json={"scenario": "atlantis", "country_count": 10})
    assert r.status_code == 422


def test_allocation_is_proportional_and_never_oversized() -> None:
    """Ядро пропорции: метод наибольших остатков, без переполнения региона."""
    sizes = {"europe": 19, "asia": 12, "africa": 3, "na": 3, "sa": 2, "oc": 1}
    for count in range(2, 41):
        alloc = _allocate_by_region(count, sizes)
        assert sum(alloc.values()) == count
        for region, seats in alloc.items():
            assert seats <= sizes[region]
        # Пропорция в целых: ни один регион не отстаёт от своей доли
        # больше чем на одно место.
        for region, seats in alloc.items():
            fair = count * sizes[region] / 40
            assert abs(seats - fair) <= 1.0, (count, region, seats, fair)
