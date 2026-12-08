"""The host's whole-stack observability endpoints (репорт 2026-12-08, п.5).

* ``GET /api/host/observability`` — counters + the recent request journal;
* ``GET /api/host/observability/download`` — the same as a text file.

Any host session is required (the journal names routes and games — aggregate
data, nothing the room should see); unlike ``HostPrincipal`` these are not
scoped to one game: the journal covers the whole stack.
"""

from __future__ import annotations

from fastapi import APIRouter, Response

from arena.api.deps import PrincipalDep
from arena.services import observability
from arena.services.auth import Principal
from arena.services.errors import Forbidden

router = APIRouter(prefix="/host", tags=["ops"])


def _ensure_host(principal: Principal) -> Principal:
    """Any host session, not scoped to one game: the journal is whole-stack."""
    if not principal.is_host:
        raise Forbidden("host only")
    return principal


HostSession = PrincipalDep


@router.get("/observability", summary="Whole-stack request journal: counters and the recent tail")
async def observability_view(principal: HostSession) -> dict[str, object]:
    _ensure_host(principal)
    return observability.snapshot()


@router.get(
    "/observability/download",
    summary="Download the request journal as a file",
    response_class=Response,
)
async def observability_download(principal: HostSession) -> Response:
    _ensure_host(principal)
    return Response(
        observability.journal_text(),
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="arena-requests.txt"'},
    )
