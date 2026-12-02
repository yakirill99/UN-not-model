"""GET /api/version: the build identity the corner badge and simulations rely on."""

import pytest
from httpx import AsyncClient

from arena import __version__
from tests.conftest import REPO_ROOT


async def test_version_serves_the_stamped_build(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ARENA_BUILD_VERSION", "v0.5.0-38-g77687c1")
    monkeypatch.setenv("ARENA_BUILD_DATE", "2026-12-01")
    r = await client.get("/api/version")
    assert r.status_code == 200
    assert r.json() == {"version": "v0.5.0-38-g77687c1", "build_date": "2026-12-01"}


async def test_version_without_a_stamp_falls_back_to_the_repo_semver(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("ARENA_BUILD_VERSION", raising=False)
    monkeypatch.delenv("ARENA_BUILD_DATE", raising=False)
    r = await client.get("/api/version")
    assert r.status_code == 200
    # `dev` would mean the VERSION file went missing from the build context.
    assert r.json()["version"] == f"v{__version__}"
    assert r.json()["build_date"] == ""


def test_package_semver_stays_in_step_with_the_version_file() -> None:
    """The bump discipline: whoever bumps one of these bumps the other in the same commit."""
    assert (REPO_ROOT / "VERSION").read_text().strip() == __version__


async def test_openapi_lists_the_version_route(client: AsyncClient) -> None:
    spec = (await client.get("/openapi.json")).json()
    assert "/api/version" in spec["paths"]
