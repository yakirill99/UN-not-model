"""Crash recovery: the process died mid-game — the game survives.

Incarnation one creates the game, collects round-one orders and resolves
it, then its lifespan closes (a simulated crash: memory, sessions and
caches are gone). Incarnation two rises over the same database file: the
host logs in with the same code, the game stands in round 2 with its
state intact, the party is finished, the journal replays, the file
exports. Партия сохранена — вопрос заказчика про «что если ляжет».
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from arena.db.migrate import create_all
from arena.main import create_app
from arena.settings import Settings
from tests.conftest import TEST_JWT_SECRET

IDS = ["russia", "usa", "china", "france", "brazil", "nigeria", "australia"]


@pytest.fixture
def db_file(tmp_path: Path) -> str:
    return f"sqlite+aiosqlite:///{tmp_path / 'crash.sqlite3'}"


@asynccontextmanager
async def incarnation(db_url: str) -> AsyncIterator[AsyncClient]:
    """Один «запуск процесса» над общей базой: живёт, пока открыт контекст."""
    app = create_app(Settings(env="test", database_url=db_url, jwt_secret=TEST_JWT_SECRET))
    async with app.router.lifespan_context(app):
        await create_all(app.state.db.engine)
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
            yield c


async def _join(c: AsyncClient, code: str) -> str:
    r = await c.post("/api/auth/join", json={"code": code})
    assert r.status_code == 200, r.text
    return r.json()["token"]


async def test_the_game_survives_the_process(db_file: str) -> None:
    # --- инкарнация 1: партия создана, первый раунд сыгран -------------------
    async with incarnation(db_file) as c1:
        r = await c1.post(
            "/api/games",
            json={
                "rules": "v2.1",
                "scenario": "world40",
                "title": "Партия, пережившая краш",
                "seed": 5,
                "country_ids": IDS,
                "bots": [{"country_id": "china", "bot": "economist"}],
                "overrides": {"params": {"rounds": 2}},
            },
        )
        assert r.status_code == 201, r.text
        game = r.json()
        host_code = game["host_code"]
        game_id = game["id"]
        human_codes = [p["join_code"] for p in game["players"] if p["kind"] == "human"]
        host = await _join(c1, host_code)
        auth = {"authorization": f"Bearer {host}"}
        for code in human_codes:
            token = await _join(c1, code)
            r = await c1.put(
                f"/api/games/{game_id}/orders",
                headers={"authorization": f"Bearer {token}"},
                json={},  # «пас» — валидный приказ
            )
            assert r.status_code == 204, r.text
        r = await c1.post(f"/api/games/{game_id}/rounds/1/resolve", headers=auth)
        assert r.status_code == 200, r.text
    # lifespan закрылся: для мира этот процесс только что умер.

    # --- инкарнация 2: тот же файл базы, те же коды --------------------------
    async with incarnation(db_file) as c2:
        host = await _join(c2, host_code)  # код ведущего пережил рестарт
        auth = {"authorization": f"Bearer {host}"}
        r = await c2.get(f"/api/games/{game_id}/round", headers=auth)
        assert r.status_code == 200, r.text
        assert r.json()["round"] == 2, "раунд 1 сыгран, состояние записано в базу"
        assert r.json()["phase"] == "orders", "после краша партия ждёт приказы, не началась заново"

        player = await _join(c2, human_codes[0])
        r = await c2.put(
            f"/api/games/{game_id}/orders",
            headers={"authorization": f"Bearer {player}"},
            json={},
        )
        assert r.status_code == 204, "код игрока тоже жив"

        r = await c2.post(f"/api/games/{game_id}/rounds/2/resolve", headers=auth)
        assert r.status_code == 200, r.text
        assert r.json()["finished"] is True

        r = await c2.get(f"/api/games/{game_id}/replay", headers=auth)
        assert r.json() == [], "журнал обеих инкарнаций складывается, расхождений нет"

        r = await c2.get(f"/api/games/{game_id}/export", headers=auth)
        assert r.status_code == 200, r.text
        assert r.headers["content-disposition"].startswith("attachment;")
        body = r.json()
        assert len(body["rounds"]) == 2, "в файле — оба раунда"

        # Игроку файл не положен: только хост выносит журнал из зала.
        r = await c2.get(
            f"/api/games/{game_id}/export", headers={"authorization": f"Bearer {player}"}
        )
        assert r.status_code == 403
