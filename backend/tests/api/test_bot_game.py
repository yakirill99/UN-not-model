"""Симуляция ботов через настоящий API — короткая партия в том же процессе.

Проверяется не «отчёт», а сама механика живого клиента: превью ростера,
вход по кодам, одновременный burst приказов от 12 «людей», резолв хостом и
бесхитростное воспроизведение журнала. Полный прогон на 40 мест — CLI
``python -m arena.sim.bot_game`` против живого стенда.
"""

from collections.abc import AsyncIterator

import httpx
import pytest
from httpx import ASGITransport, AsyncClient

from arena.db.migrate import create_all
from arena.main import create_app
from arena.settings import Settings
from arena.sim.bot_game import run_simulation
from tests.conftest import TEST_JWT_SECRET


@pytest.fixture
async def bot_app() -> AsyncIterator[httpx.ASGITransport]:
    app = create_app(
        Settings(
            env="test",
            database_url="sqlite+aiosqlite://",
            jwt_secret=TEST_JWT_SECRET,
        )
    )
    async with app.router.lifespan_context(app):
        await create_all(app.state.db.engine)
        yield ASGITransport(app=app)


async def test_a_full_bot_game_rides_the_real_api(bot_app: httpx.ASGITransport) -> None:
    def make_client() -> AsyncClient:
        return AsyncClient(transport=bot_app, base_url="http://test")

    report = await run_simulation(
        make_client, scenario="world40", countries=12, humans=12, rules="v2.1", rounds=2, seed=3
    )

    assert report.config["countries"] == 12
    assert report.config["humans"] == 12
    assert report.rounds_played == 2, "партия обязана дойти до конца"
    assert report.failures == [], [f.model_dump() for f in report.failures]
    assert report.replay_divergences == 0, "журнал воспроизводится движком без расхождений"
    assert report.requests >= 12 * 2 * 3, "каждый игрок: наблюдение + действия + приказ"
    assert len(report.standings) == 12
    # Все приказы дошли: ни один раунд не потерял ни одного игрока.
    assert all(st.failed_orders == 0 for st in report.per_round)
