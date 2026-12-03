"""Реальная партия ботов через HTTP API — живые запросы, не «фантомные отчёты».

Симуляция сидит на месте игроков: создаёт партию через ``POST /api/games``
(страны — через превью ростера, как в подменю ведущего), заходит хостом и
«человеческими» местами по кодам входа, каждый раунд собирает наблюдение и
пространство действий, решает приказы ботом НА КЛИЕНТЕ и отправляет их через
``PUT /orders``, а раунд закрывает хост через ``POST /rounds/{n}/resolve``.
Так проходят все пути реального клиента: авторизация, наблюдение, приказы,
резолв, журнал. Каждая ошибка пишется в отчёт с местом и статусом — это и
есть карта «где крашится».

CLI (против живого стенда)::

    uv run python -m arena.sim.bot_game                       # 40 мест, все через API
    uv run python -m arena.sim.bot_game --humans 20           # 20 живых + 20 серверных ботов
    uv run python -m arena.sim.bot_game --base-url http://127.0.0.1:8080 --report game.json

Без стенда тест гоняет ту же функцию через in-process ASGI-клиент
(tests/api/test_bot_game.py) — код пути один и тот же.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx
from pydantic import BaseModel

from arena.agents.bots import make_bot
from arena.engine.actions import ActionSpace
from arena.engine.observe import Observation

KINDS = ["random", "economist", "ecologist", "aggressor", "avenger"]


class Failure(BaseModel):
    round: int
    country: str
    path: str
    status: int
    detail: str


class RoundStat(BaseModel):
    round: int
    submitted: int
    failed_orders: int
    orders_s: float
    resolve_s: float
    events: int


class Report(BaseModel):
    game_id: str
    config: dict[str, Any]
    rounds_played: int
    requests: int
    failed: int
    slowest_request_ms: float
    per_round: list[RoundStat]
    failures: list[Failure]
    replay_divergences: int
    standings: list[list[Any]]
    wall_s: float


async def run_simulation(
    make_client: Callable[[], httpx.AsyncClient],
    *,
    scenario: str = "world40",
    countries: int = 40,
    humans: int = 40,
    rules: str = "v2.1",
    rounds: int = 6,
    seed: int = 7,
    title: str = "Симуляция ботов",
) -> Report:
    """Прогнать одну партию до конца; исключение — только если API сломан в хребет."""
    counters = {"requests": 0, "failed": 0, "slowest_ms": 0.0}
    failures: list[Failure] = []

    def note(resp: httpx.Response) -> None:
        counters["requests"] += 1
        counters["slowest_ms"] = max(counters["slowest_ms"], resp.elapsed.total_seconds() * 1000)

    async with make_client() as anon:
        # Ростер — как в подменю: превью по (scenario, count, seed) даёт тот же
        # список стран, что и create с тем же seed; явный список уходит в create.
        r = await anon.post(
            "/api/games/preview",
            json={"scenario": scenario, "country_count": countries, "seed": seed},
        )
        note(r)
        r.raise_for_status()
        slots = r.json()["slots"]
        if not slots:
            raise RuntimeError("preview returned no slots")
        country_ids = [s["country_id"] for s in slots]
        n_humans = min(humans, len(slots))
        human_ids = {s["country_id"] for s in slots[:n_humans]}
        # Серверные боты занимают остальные места; их приказы движок делает сам.
        bots = [
            {"country_id": c, "bot": KINDS[(i + seed) % len(KINDS)]}
            for i, c in enumerate(country_ids)
            if c not in human_ids
        ]
        r = await anon.post(
            "/api/games",
            json={
                "rules": rules,
                "title": title,
                "scenario": scenario,
                "seed": seed,
                "mode": "live",
                "country_ids": country_ids,
                "bots": bots,
                "overrides": {"params": {"rounds": rounds}},
            },
        )
        note(r)
        r.raise_for_status()
        game = r.json()
        game_id = game["id"]
        host_token = (await _join(anon, game["host_code"], counters))["token"]
        human_tokens: dict[str, str] = {}
        for p in game["players"]:
            if p["kind"] == "human":
                human_tokens[p["country_id"]] = (await _join(anon, p["join_code"], counters))[
                    "token"
                ]

    per_round: list[RoundStat] = []
    standings: list[list[Any]] = []
    t0 = time.perf_counter()
    async with make_client() as client:
        round_no = 1
        while True:
            r = await client.get(f"/api/games/{game_id}/round", headers=_auth(host_token))
            note(r)
            r.raise_for_status()
            status = r.json()
            if status["phase"] == "done" or status["status"] == "finished":
                break
            round_no = status["round"]

            # Все «люди» жмут «отправить» разом — это и есть хаос, который
            # ловим: одновременный burst наблюдений и приказов.
            t = time.perf_counter()
            results = await asyncio.gather(
                *(
                    _one_player(client, game_id, country, token, round_no, seed, counters, failures)
                    for country, token in human_tokens.items()
                )
            )
            orders_s = time.perf_counter() - t
            submitted = sum(1 for ok in results if ok)

            t = time.perf_counter()
            r = await client.post(
                f"/api/games/{game_id}/rounds/{round_no}/resolve",
                headers=_auth(host_token),
            )
            note(r)
            resolve_s = time.perf_counter() - t
            if r.status_code >= 400:
                raise RuntimeError(f"resolve failed at round {round_no}: {r.text}")
            result = r.json()
            standings = result["standings"]
            per_round.append(
                RoundStat(
                    round=round_no,
                    submitted=submitted,
                    failed_orders=len(human_tokens) - submitted,
                    orders_s=round(orders_s, 3),
                    resolve_s=round(resolve_s, 3),
                    events=result["events"],
                )
            )
            round_no += 1

        # Журнал: партия обязана воспроизводиться — расхождение это баг.
        r = await client.get(f"/api/games/{game_id}/replay", headers=_auth(host_token))
        note(r)
        r.raise_for_status()
        divergences = len(r.json())

    return Report(
        game_id=str(game_id),
        config={
            "scenario": scenario,
            "countries": len(country_ids),
            "humans": n_humans,
            "server_bots": len(bots),
            "rules": rules,
            "rounds": rounds,
            "seed": seed,
        },
        rounds_played=len(per_round),
        requests=counters["requests"],
        failed=counters["failed"],
        slowest_request_ms=round(counters["slowest_ms"], 1),
        per_round=per_round,
        failures=failures,
        replay_divergences=divergences,
        standings=standings,
        wall_s=round(time.perf_counter() - t0, 1),
    )


async def _join(anon: httpx.AsyncClient, code: str, counters: dict[str, Any]) -> dict[str, Any]:
    r = await anon.post("/api/auth/join", json={"code": code})
    counters["requests"] += 1
    r.raise_for_status()
    return dict(r.json())


def _auth(token: str) -> dict[str, str]:
    return {"authorization": f"Bearer {token}"}


async def _one_player(
    client: httpx.AsyncClient,
    game_id: str,
    country: str,
    token: str,
    round_no: int,
    seed: int,
    counters: dict[str, Any],
    failures: list[Failure],
) -> bool:
    """Один раунд одного игрока: увидел → решил → отправил. ``True`` = приказ принят."""
    try:
        r = await client.get(f"/api/games/{game_id}/observation", headers=_auth(token))
        note_resp(r, counters)
        r.raise_for_status()
        obs = Observation.model_validate(r.json())
        r = await client.get(f"/api/games/{game_id}/action-space", headers=_auth(token))
        note_resp(r, counters)
        r.raise_for_status()
        space = ActionSpace.model_validate(r.json())
        bot = make_bot(KINDS[(seed + round_no + sum(map(ord, country))) % len(KINDS)], seed=seed)
        orders = bot.act(obs, space)
        r = await client.put(
            f"/api/games/{game_id}/orders",
            headers=_auth(token),
            json=orders.model_dump(mode="json"),
        )
        note_resp(r, counters)
        if r.status_code >= 400:
            counters["failed"] += 1
            failures.append(
                Failure(
                    round=round_no,
                    country=country,
                    path="/orders",
                    status=r.status_code,
                    detail=r.text[:200],
                )
            )
            return False
        return True
    except httpx.HTTPError as exc:
        counters["failed"] += 1
        failures.append(
            Failure(
                round=round_no,
                country=country,
                path=exc.request.url.path if exc.request else "?",
                status=0,
                detail=repr(exc)[:200],
            )
        )
        return False


def note_resp(r: httpx.Response, counters: dict[str, Any]) -> None:
    counters["requests"] += 1
    counters["slowest_ms"] = max(counters["slowest_ms"], r.elapsed.total_seconds() * 1000)


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--base-url", default="http://localhost:8080")
    p.add_argument("--scenario", default="world40")
    p.add_argument("--countries", type=int, default=40)
    p.add_argument("--humans", type=int, default=40, help="сколько мест идут через API")
    p.add_argument("--rounds", type=int, default=6)
    p.add_argument("--rules", default="v2.1")
    p.add_argument("--seed", type=int, default=7)
    p.add_argument("--report", default="", help="куда положить JSON-отчёт")
    p.add_argument("--timeout", type=float, default=30.0)
    args = p.parse_args(argv)

    def make_client() -> httpx.AsyncClient:
        return httpx.AsyncClient(base_url=args.base_url, timeout=args.timeout)

    report = asyncio.run(
        run_simulation(
            make_client,
            scenario=args.scenario,
            countries=args.countries,
            humans=args.humans,
            rules=args.rules,
            rounds=args.rounds,
            seed=args.seed,
        )
    )
    print(
        f"game {report.game_id}: {report.config['countries']} мест "
        f"({report.config['humans']} через API), {report.rounds_played} раундов, "
        f"{report.requests} запросов, ошибок {report.failed}, "
        f"самый медленный {report.slowest_request_ms} мс, wall {report.wall_s} с"
    )
    for st in report.per_round:
        print(
            f"  раунд {st.round}: приказы {st.orders_s} с "
            f"({st.submitted} принято, {st.failed_orders} нет), "
            f"резолв {st.resolve_s} с, событий {st.events}"
        )
    for f in report.failures:
        print(f"  ! {f.round}/{f.country} {f.path} {f.status}: {f.detail}")
    print(f"  расхождений при воспроизведении: {report.replay_divergences}")
    top = ", ".join(f"{c} {s}" for c, s in report.standings[:3])
    print(f"  призёры: {top}")
    if args.report:
        Path(args.report).write_text(
            json.dumps(report.model_dump(mode="json"), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        print(f"  отчёт: {args.report}")
    return 1 if (report.failed or report.replay_divergences) else 0


if __name__ == "__main__":
    raise SystemExit(main())
