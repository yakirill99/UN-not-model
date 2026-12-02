"""Golden v2.1: the event deck rides with a fixed scripted game, frozen snapshot.

The script touches the card-affected paths (eco programs, the social program,
nuclear research, aid) and the host re-draws the card once, so the snapshot
freezes the deck's numbers (GAME_RULES_2.md 8). Regenerate with
    UPDATE_GOLDEN=1 uv run pytest tests/golden/test_golden_v21.py
and review the diff in the PR.
"""

import json
import os
from pathlib import Path

import pytest

from arena.engine.orders import CountryOrders, HostInput
from arena.engine.rules import load_rules
from arena.engine.runner import ScriptedAgent, diff_states, run_game
from arena.engine.scenario import load_scenario
from arena.engine.state import GameState
from tests.conftest import REPO_ROOT

SNAPSHOT = Path(__file__).with_name("equal_v2.1_seed11.json")

SCRIPT = {
    "russia": {
        1: CountryOrders(eco_programs=1),
        2: CountryOrders(invest=["moscow"] * 2),
        4: CountryOrders(social_program=True),
        5: CountryOrders(aid={"usa": 150}),
    },
    "usa": {
        1: CountryOrders(eco_programs=2),
        2: CountryOrders(social_program=True),
        3: CountryOrders(nuclear_tech=True),
        5: CountryOrders(invest=["washington"]),
    },
    "france": {
        2: CountryOrders(eco_programs=1, invest=["paris"]),
        3: CountryOrders(sanctions=["russia"]),
        6: CountryOrders(social_program=True),
    },
    "iran": {
        1: CountryOrders(invest=["tehran"]),
        3: CountryOrders(aid={"france": 100}),
        4: CountryOrders(eco_programs=1),
    },
    "dprk": {
        2: CountryOrders(invest=["pyongyang"] * 2),
        5: CountryOrders(eco_programs=2),
    },
}
LAUGH = {1: "dprk", 3: "iran", 5: "dprk"}
# The host's veto fires once (round 3): the re-draw is part of the frozen game.
REPLACED_ROUNDS = {3}


def _play() -> GameState:
    rules = load_rules("v2.1", REPO_ROOT / "rules")
    initial = load_scenario(REPO_ROOT / "scenarios" / "equal.yaml").initial_state()
    agents = {c: ScriptedAgent(s) for c, s in SCRIPT.items()}
    log = run_game(
        initial,
        rules,
        agents,
        seed=11,
        scenario_id="equal",
        host=lambda r, _s: HostInput(
            laugh_winner=LAUGH.get(r), event_replaced=r in REPLACED_ROUNDS
        ),
    )
    return log.final_state


@pytest.mark.golden
def test_golden_v21_equal_seed11() -> None:
    final = _play()
    if os.environ.get("UPDATE_GOLDEN"):
        SNAPSHOT.write_text(
            json.dumps(final.model_dump(mode="json"), indent=1, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        pytest.skip("golden snapshot regenerated")
    assert SNAPSHOT.exists(), "run with UPDATE_GOLDEN=1 to create the snapshot"
    expected = GameState.model_validate_json(SNAPSHOT.read_text(encoding="utf-8"))
    diffs = list(diff_states(expected, final))
    assert diffs == [], "engine result differs from the golden snapshot:\n" + "\n".join(
        f"  {p}: snapshot {a!r} -> now {b!r}" for p, a, b in diffs
    )
