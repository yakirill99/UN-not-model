"""The build version pipeline: git -> APP_VERSION -> image -> UI badge / /api/version.

The 2026-12-02 incident: `just prod-up` called `docker compose up --build`
directly, bypassing scripts/prod-up.sh — APP_VERSION never got set, the image
fell back to the bare semver from the VERSION file and the corner badge showed
«v0.5.0» with no commit id. The endpoint tests in test_version.py stay green
because the endpoint honours a stamped env that was simply never stamped.

These tests pin the *wiring* between the four files that carry the version:

    scripts/prod-up.sh  ->  compose.prod.yaml (build args + image tags)
                        ->  backend/Dockerfile (ARENA_BUILD_VERSION env)
                        ->  frontend/Dockerfile (VITE_APP_VERSION)

Change any link and one of these tests goes red; a green suite here means
`just prod-up` bakes the exact git version into the running stand.
"""

from tests.conftest import REPO_ROOT

JUSTFILE = (REPO_ROOT / "justfile").read_text(encoding="utf-8")
PROD_UP_SH = (REPO_ROOT / "scripts" / "prod-up.sh").read_text(encoding="utf-8")
COMPOSE = (REPO_ROOT / "compose.prod.yaml").read_text(encoding="utf-8")
API_DOCKERFILE = (REPO_ROOT / "backend" / "Dockerfile").read_text(encoding="utf-8")
WEB_DOCKERFILE = (REPO_ROOT / "frontend" / "Dockerfile").read_text(encoding="utf-8")


def test_just_prod_up_delegates_to_the_stamping_script() -> None:
    """The entrypoint users actually run must go through prod-up.sh.

    Calling `docker compose up --build` from the justfile directly is the
    regression that caused the incident — the recipe has no git information.
    """
    prod_up = _recipe("prod-up")
    assert "scripts/prod-up.sh" in prod_up, (
        "just prod-up должен звать scripts/prod-up.sh (штампует git-версию); "
        "прямой `docker compose up --build` собирает образ без версии коммита"
    )
    # The script is called *before* anything compose, so the export is in place.
    lines = [ln.strip() for ln in prod_up.splitlines() if ln.strip()]
    assert lines.index("bash scripts/prod-up.sh") == 0


def test_prod_up_sh_stamps_the_full_git_version() -> None:
    """v<semver>-<count>-g<sha>[-dirty]: every rebuild is traceable to a commit."""
    assert 'export APP_VERSION="v${semver}-${count}-g${sha}${dirty}"' in PROD_UP_SH
    # semver from the VERSION file, sha and count from git — not hardcoded.
    assert 'semver="$(cat VERSION' in PROD_UP_SH
    assert 'sha="$(git rev-parse --short HEAD' in PROD_UP_SH
    assert 'count="$(git rev-list --count HEAD' in PROD_UP_SH
    # Uncommitted changes must be visible in the version, not silently dropped.
    assert "dirty" in PROD_UP_SH
    # The compose call rides in the same process, so the export reaches it.
    assert "exec docker compose" in PROD_UP_SH


def test_compose_passes_the_version_to_both_images() -> None:
    """APP_VERSION is a build arg of api and web and tags both images."""
    for service in ("api", "web"):
        section = _compose_service(service)
        assert "APP_VERSION: ${APP_VERSION:-}" in section, (
            f"compose.prod.yaml: сервис {service} должен принимать build arg APP_VERSION"
        )
        assert "world-arena-prod-" + service + ":${APP_VERSION:-manual}" in section, (
            f"compose.prod.yaml: образ {service} должен получать тег версии"
        )


def test_backend_image_bakes_the_stamped_version() -> None:
    """/api/version reads ARENA_BUILD_VERSION, so the arg must land as an env."""
    assert "ARG APP_VERSION" in API_DOCKERFILE
    assert "ARENA_BUILD_VERSION=${APP_VERSION}" in API_DOCKERFILE


def test_frontend_image_bakes_the_stamped_version() -> None:
    """The UI badge (BuildVersion.tsx) reads VITE_APP_VERSION at build time."""
    assert 'VITE_APP_VERSION="${APP_VERSION:-' in WEB_DOCKERFILE


# --- helpers ----------------------------------------------------------------


def _recipe(name: str) -> str:
    """The body of a justfile recipe (name line to the first blank line)."""
    lines = JUSTFILE.splitlines()
    for i, ln in enumerate(lines):
        if ln.startswith(f"{name}:"):
            body: list[str] = []
            for follow in lines[i + 1 :]:
                if follow.strip() == "" or (
                    follow
                    and not follow.startswith((" ", "\t", "@", "\t"))
                    and ":" in follow
                    and not follow.startswith("#")
                ):
                    break
                body.append(follow)
            return "\n".join(body)
    raise AssertionError(f"justfile: рецепт {name} не найден")


def _compose_service(name: str) -> str:
    """The text of one service block of compose.prod.yaml."""
    lines = COMPOSE.splitlines()
    start = next(i for i, ln in enumerate(lines) if ln == f"  {name}:")
    body: list[str] = []
    for ln in lines[start + 1 :]:
        if ln.strip() and not ln.startswith("    "):
            break
        body.append(ln)
    return "\n".join(body)
