"""The create-game contract between the UI and the API.

The 2026-12 incident: the frontend started sending
``overrides: {params: {tech_from_round: 1}}`` on every create, an older deployed
API (RuleSet forbids extra inputs) answered 422 to *every* «Создать игру», and
all unit tests stayed green — the frontend mocks the API client, the backend
tests only knew the new engine. These tests pin the exact bodies the UI sends
(frontend/src/pages/NewGamePage.tsx, ``submit``) against the real FastAPI app;
keep the two in sync, a 422 here means the UI cannot create games.
"""

from typing import Any

from httpx import AsyncClient
from pytest import mark

# Exactly what NewGamePage builds when the host touches nothing.
UI_DEFAULT_BODY: dict[str, Any] = {
    "rules": "v1.0",
    "title": "",
    "scenario": "smolny",
    "seed": 1,
    "mode": "live",
    "bots": [
        {"country_id": "france", "bot": "ecologist"},
        {"country_id": "iran", "bot": "economist"},
        {"country_id": "dprk", "bot": "aggressor"},
    ],
}


@mark.parametrize("rules", ["v1.0", "v2.0"])
@mark.parametrize("tech_from_round", [1, 2, 3])
async def test_the_ui_payload_creates_a_game(
    client: AsyncClient, rules: str, tech_from_round: int
) -> None:
    body = {**UI_DEFAULT_BODY, "rules": rules}
    if tech_from_round != 1:  # the page adds the override only off the default
        body["overrides"] = {"params": {"tech_from_round": tech_from_round}}
    r = await client.post("/api/games", json=body)
    assert r.status_code == 201, r.text
    assert r.json()["rules_version"].startswith(rules.removeprefix("v"))


async def test_the_default_body_sends_no_unknown_rule_inputs(client: AsyncClient) -> None:
    """An override the engine does not declare must fail loudly in tests, not live."""
    r = await client.post("/api/games", json=UI_DEFAULT_BODY)
    assert r.status_code == 201, r.text
    poisoned = {**UI_DEFAULT_BODY, "overrides": {"params": {"not_a_rule": 1}}}
    r = await client.post("/api/games", json=poisoned)
    assert r.status_code == 422, "unknown rule inputs must not pass validation"
