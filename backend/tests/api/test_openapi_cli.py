"""The ``arena.openapi`` CLI (the ``just openapi`` behind the scenes).

``test_openapi_snapshot.py`` checks that the committed snapshot matches the
app. These tests cover the CLI itself: ``--out`` writes exactly the rendered
document, ``--check`` passes on a fresh file and fails (exit 1) on a stale
one — the guard that tells a contributor to regenerate the snapshot.
"""

from pathlib import Path

from arena.openapi import main, openapi_document, render


def test_cli_writes_the_rendered_document(tmp_path: Path) -> None:
    out = tmp_path / "nested" / "openapi.json"
    assert main(["--out", str(out)]) == 0
    assert out.exists()
    assert out.read_text(encoding="utf-8") == render(openapi_document())


def test_cli_check_passes_on_a_fresh_snapshot(tmp_path: Path) -> None:
    out = tmp_path / "openapi.json"
    main(["--out", str(out)])
    assert main(["--out", str(out), "--check"]) == 0


def test_cli_check_fails_on_a_drifted_snapshot(tmp_path: Path, capsys) -> None:
    out = tmp_path / "openapi.json"
    out.write_text("{}\n", encoding="utf-8")
    assert main(["--out", str(out), "--check"]) == 1
    assert "out of date" in capsys.readouterr().err
