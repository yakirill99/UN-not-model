"""Достать партию из базы как файлы: полный журнал JSON + отчёт по игрокам.

Работает без живого API — напрямую из базы, поэтому годится именно для
«сайт лёг, а партия?»: ``GET /api/games/{id}/export`` делает то же самое
через HTTP, когда сайт ещё стоит.

::

    uv run python -m arena.export_game <game_id>            # оба файла в .
    uv run python -m arena.export_game <game_id> --out DIR
    uv run python -m arena.export_game <game_id> --json-only

Файлы: ``game-<id>-log.json`` (движковый GameLog — воспроизводится
движком на 100%), ``game-<id>-report.md`` (по игроку: что приказал в
каждом раунде и что с ним произошло).
"""

from __future__ import annotations

import argparse
import asyncio
import uuid
from pathlib import Path

from arena.db import Database
from arena.db.models import Game
from arena.engine.orders import CountryOrders
from arena.engine.runner import GameLog
from arena.engine.state import score_of
from arena.services.export import export_log
from arena.settings import get_settings


def _counted(items: list[str]) -> str:
    """«abuja, abuja, abuja» -> «abuja ×3» — порядок сохранён, повторы свёрнуты."""
    seen: dict[str, int] = {}
    for i in items:
        seen[i] = seen.get(i, 0) + 1
    return ", ".join(i if n == 1 else f"{i} ×{n}" for i, n in seen.items())


def orders_text(o: CountryOrders) -> str:
    """Приказы одной страны одним списком — как их читает ведущий."""
    parts: list[str] = []
    if o.invest:
        parts.append("инвестиции: " + _counted(o.invest))
    if o.eco_programs:
        parts.append(f"эко-программы ×{o.eco_programs}")
    if o.nuclear_tech:
        parts.append("изучает ядерную технологию")
    if o.bombs:
        parts.append(f"бомб ×{o.bombs}")
    if o.strikes:
        parts.append("удары: " + _counted(o.strikes))
    if o.shields:
        parts.append("щиты: " + _counted(o.shields))
    if o.sanctions:
        parts.append("санкции: " + _counted(o.sanctions))
    if o.aid:
        parts.append("помощь: " + ", ".join(f"{k} ${v}" for k, v in o.aid.items()))
    if o.social_program:
        parts.append("социальная программа")
    if o.resolution:
        target = f" → {o.resolution_target}" if o.resolution_target else ""
        parts.append(f"резолюция {o.resolution}{target}")
    if o.resolution2:
        target = f" → {o.resolution2_target}" if o.resolution2_target else ""
        parts.append(f"резолюция² {o.resolution2}{target}")
    if o.resolution_vote:
        votes = {"for": "за", "against": "против", "abstain": "воздержался"}
        parts.append(f"голосование: {votes.get(o.resolution_vote, o.resolution_vote)}")
    return "; ".join(parts) or "пас"


# Рутинная бухгалтерия раунда: повторяется у каждой страны каждый раунд и
# повторяет то, что и так видно в колонке приказов. Она остаётся в JSON-файле,
# из человекочитаемого отчёта убирается — иначе «удар по Москве» тонет в
# «life_level_computed ×3; rating_updated; round_ended».
ROUTINE_EVENTS = frozenset(
    {
        "life_level_computed",
        "stability_changed",
        "rating_updated",
        "income_credited",
        "private_investments_credited",
        "round_ended",
        "budget_spent",
        "city_invested",
    }
)


def _events_text(log: GameLog, country_id: str) -> dict[int, str]:
    """Значимые события раунда, где страна — актор или цель.

    Формат «тип (кто→кому)»; повторы сворачиваются в «тип ×N (кто→кому)».
    """
    out: dict[int, dict[str, int]] = {}
    for rec in log.rounds:
        for e in rec.events:
            etype = getattr(e, "type", "?")
            if etype in ROUTINE_EVENTS:
                continue
            actor = getattr(e, "actor", None)
            target = getattr(e, "target", None)
            if country_id not in (actor, target):
                continue
            arrow = f" ({actor}→{target})" if actor or target else ""
            bucket = out.setdefault(rec.round, {})
            bucket[f"{etype}{arrow}"] = bucket.get(f"{etype}{arrow}", 0) + 1
    return {
        r: "; ".join(item if n == 1 else f"{item} ×{n}" for item, n in sorted(items.items()))
        for r, items in sorted(out.items())
        if items
    }


def report_markdown(title: str, game: Game, log: GameLog) -> str:
    major = int(log.rules_version.split(".")[0])
    lines: list[str] = [
        f"# Партия «{title}» — журнал по игрокам",
        "",
        f"* game id: `{game.id}`",
        f"* правила: {log.rules_version}, сценарий: {log.scenario_id}, seed: {log.seed}",
        f"* состояние: {game.status} ({game.phase}), сыграно раундов: {len(log.rounds)}",
        "",
        "Каждая страна — что приказала в раунде и что произошло с её участием.",
        "События показаны как `тип (актор→цель)`; полный машинный журнал — "
        "в JSON-файле рядом, он воспроизводится движком без расхождений.",
        "",
    ]
    final = log.final_state
    standings = sorted(final.countries, key=lambda c: -score_of(c, major))
    for place, c in enumerate(standings, 1):
        lines.append(f"## {place}. {c.name} ({c.id}) — {score_of(c, major)}")
        lines.append("")
        lines.append("| Раунд | Приказы | События с участием |")
        lines.append("|---|---|---|")
        touched = _events_text(log, c.id)
        for rec in log.rounds:
            o = rec.orders.orders.get(c.id)
            lines.append(
                f"| {rec.round} | {orders_text(o) if o else '—'} | {touched.get(rec.round, '—')} |"
            )
        lines.append("")
    lines.append(
        "### Экология мира по раундам\n\n"
        + " ".join(f"р{rec.round}: {rec.state_after.ecology}%" for rec in log.rounds)
        + f" (старт {log.initial_state.ecology}%)\n"
    )
    return "\n".join(lines)


async def export_files(game_id: uuid.UUID, out_dir: Path, json_only: bool) -> list[Path]:
    settings = get_settings()
    db = Database(settings)
    try:
        async with db.sessions() as session:
            game = await session.get(Game, game_id)
            if game is None:
                raise SystemExit(f"game {game_id} not found")
            log = await export_log(session, game_id)
            written: list[Path] = []
            jpath = out_dir / f"game-{game_id}-log.json"
            jpath.write_text(log.model_dump_json(indent=2), encoding="utf-8")
            written.append(jpath)
            if not json_only:
                mpath = out_dir / f"game-{game_id}-report.md"
                mpath.write_text(
                    report_markdown(game.title or game.scenario_id, game, log), encoding="utf-8"
                )
                written.append(mpath)
            return written
    finally:
        await db.dispose()


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("game_id", help="id партии из URL панели ведущего")
    p.add_argument("--out", default=".", help="куда писать файлы (по умолчанию текущая папка)")
    p.add_argument("--json-only", action="store_true", help="без человекочитаемого отчёта")
    args = p.parse_args(argv)

    try:
        game_id = uuid.UUID(args.game_id)
    except ValueError as exc:
        raise SystemExit(f"game id должен быть UUID: {exc}") from exc
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    for f in asyncio.run(export_files(game_id, out_dir, args.json_only)):
        print(f"написан {f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
