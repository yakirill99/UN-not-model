"""Build identity: which exact build is running, for tests, simulations and logs.

The version is stamped at image build time (``scripts/prod-up.sh`` derives it from
git: ``v0.5.0-38-g77687c1``) and arrives as ``ARENA_BUILD_VERSION``. A plain
``docker compose up --build`` without the wrapper has no git information — the
semver from the repo's ``VERSION`` file is the fallback, and a dev server reports
``dev``. ``GET /api/version`` serves the same string, so a simulation report can
name the build that produced it.
"""

from __future__ import annotations

import os
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parents[2]
_VERSION_FILE = _REPO_ROOT / "VERSION"


def build_version() -> str:
    """The build version: env stamp from the image, then the VERSION file, then ``dev``."""
    stamped = os.environ.get("ARENA_BUILD_VERSION", "").strip()
    if stamped:
        return stamped
    if _VERSION_FILE.is_file():
        return f"v{_VERSION_FILE.read_text().strip()}"
    return "dev"


def build_date() -> str:
    """The build date (``YYYY-MM-DD``) or an empty string when not stamped."""
    return os.environ.get("ARENA_BUILD_DATE", "").strip()
