"""The whole-stack request journal (репорт 2026-12-08, п.5).

The party log (``/api/games/{id}/export``) records the GAME; the tunnel console
records the process. This module is the bridge: every HTTP request the backend
serves is counted and journalled in memory — route, status, duration, which
game it touched — so the host can answer «сколько было обращений к серверу и
куда» without shell access, and download the journal as a file.

Scope, honestly bounded: the in-memory ring keeps the LAST
``JOURNAL_LIMIT`` requests (a long party streams thousands; the totals keep
counting regardless) and the process's restart clears it. Uvicorn's own
console/tunnel log remains the full raw history.
"""

from __future__ import annotations

from collections import Counter, deque
from datetime import UTC, datetime

JOURNAL_LIMIT = 1000


class RequestEntry:
    __slots__ = ("game_id", "method", "ms", "route", "status", "ts")

    def __init__(
        self, ts: str, method: str, route: str, status: int, ms: float, game_id: str | None
    ) -> None:
        self.ts = ts
        self.method = method
        self.route = route
        self.status = status
        self.ms = ms
        self.game_id = game_id

    def as_dict(self) -> dict[str, object]:
        return {
            "ts": self.ts,
            "method": self.method,
            "route": self.route,
            "status": self.status,
            "ms": round(self.ms, 1),
            "game_id": self.game_id,
        }


_started_at: str = datetime.now(UTC).isoformat(timespec="seconds")
_requests_total = 0
_errors_total = 0
_by_route: Counter[str] = Counter()
_journal: deque[RequestEntry] = deque(maxlen=JOURNAL_LIMIT)


def reset() -> None:
    """Test hook: a fresh journal so counts stay predictable."""
    global _started_at, _requests_total, _errors_total
    _started_at = datetime.now(UTC).isoformat(timespec="seconds")
    _requests_total = 0
    _errors_total = 0
    _by_route.clear()
    _journal.clear()


def record(route: str, method: str, status: int, ms: float, game_id: str | None = None) -> None:
    """One served request: counts and journal (5xx counts as an error)."""
    global _requests_total, _errors_total
    _requests_total += 1
    if status >= 500:
        _errors_total += 1
    _by_route[f"{method} {route}"] += 1
    ts = datetime.now(UTC).isoformat(timespec="milliseconds")
    _journal.append(RequestEntry(ts, method, route, status, ms, game_id))


def snapshot() -> dict[str, object]:
    """What the host panel shows: totals, per-route counts, the recent tail."""
    return {
        "started_at": _started_at,
        "requests_total": _requests_total,
        "errors_total": _errors_total,
        "by_route": dict(_by_route.most_common()),
        "recent": [e.as_dict() for e in reversed(_journal)],
    }


def journal_text() -> str:
    """The download: counters first, then the journal as one JSONL tail."""
    lines = [
        f"# world-arena request journal (since {_started_at})",
        f"# requests_total={_requests_total} errors_total={_errors_total}",
        f"# ring keeps the last {JOURNAL_LIMIT} requests",
    ]
    for e in reversed(_journal):
        d = e.as_dict()
        head = "\t".join(str(d[k]) for k in ("ts", "method", "route", "status"))
        lines.append(f"{head}\t{d['ms']}ms\tgame={d['game_id'] or '-'}")
    return "\n".join(lines) + "\n"


__all__ = ["JOURNAL_LIMIT", "journal_text", "record", "reset", "snapshot"]
