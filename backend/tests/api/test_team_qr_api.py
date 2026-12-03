"""The host's per-team QR cards (репорт 2026-12-03, п.8): одна вкладка на
команду, QR с глубокой ссылкой «?code=<join_code>» — сканируешь и сразу в
игре. Host-only; у ботов QR нет."""

from __future__ import annotations

from typing import Any

import pytest

from .test_hall_api import _create, _join  # noqa: F401  (fixtures reuse)

_BEARER = {"Authorization": ""}


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_team_qr_carries_the_deep_link(client: Any) -> None:
    g = await _create(client)
    host = await _join(client, g["host_code"])
    player = next(p for p in g["players"] if p["kind"] != "bot")

    r = await client.get(
        f"/api/games/{g['id']}/teams/{player['country_id']}/qr.svg",
        headers=_bearer(host["token"]),
    )
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("image/svg+xml")
    assert "immutable" in r.headers["cache-control"]
    # Белая подложка (репорт «чёрные квадраты»; segno сжимает #ffffff → #fff).
    assert 'fill="#fff"' in r.text


async def test_team_qr_payload_encodes_the_deep_link() -> None:
    # Сам QR — матрица, кода в тексте SVG нет; payload проверяем функцией.
    from arena.services.hall import team_qr_payload

    assert (
        team_qr_payload("https://world-arena.a.2na.am/", "RUS-A1B2C3")
        == "https://world-arena.a.2na.am/?code=RUS-A1B2C3"
    )


@pytest.mark.asyncio
async def test_team_qr_is_host_only(client: Any) -> None:
    g = await _create(client)
    player = next(p for p in g["players"] if p["kind"] != "bot")

    # Никто не авторизован: игрок не должен тянуть чужие ссылки входа.
    r = await client.get(f"/api/games/{g['id']}/teams/{player['country_id']}/qr.svg")
    assert r.status_code in (401, 403)

    # Ботовское место тоже имеет код — роут не спец-кейсит (вкладка покажет
    # страницу, а join по ботовскому коду всё равно отклонит 409-м).
    bot = next(p for p in g["players"] if p["kind"] == "bot")
    host = await _join(client, g["host_code"])
    r = await client.get(
        f"/api/games/{g['id']}/teams/{bot['country_id']}/qr.svg",
        headers=_bearer(host["token"]),
    )
    assert r.status_code == 200
