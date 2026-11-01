"""The desktop launcher's per-launch token guards local-mode endpoints."""

from __future__ import annotations

from fastapi.testclient import TestClient

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import create_app_context

TOKEN = "launch-token-0123456789"


def _client(database_url: str, *, token: str | None = None, cors: bool = False) -> TestClient:
    context = create_app_context(
        database_url=database_url,
        environment="test",
        auth_mode="local",
        local_api_token=token,
        cors_origins=("http://tauri.localhost",) if cors else (),
    )
    return TestClient(create_app(context), raise_server_exceptions=False)


def test_local_mode_without_a_launch_token_stays_open(database_url: str) -> None:
    client = _client(database_url, token="")
    assert client.get("/v1/decks").status_code == 200


def test_local_mode_requires_the_launch_token(database_url: str) -> None:
    client = _client(database_url, token=TOKEN)

    missing = client.get("/v1/decks")
    assert missing.status_code == 401
    assert missing.json()["error"]["code"] == "unauthorized"

    wrong = client.get("/v1/decks", headers={"Authorization": "Bearer nope"})
    assert wrong.status_code == 401

    ok = client.get("/v1/decks", headers={"Authorization": f"Bearer {TOKEN}"})
    assert ok.status_code == 200
    assert len(ok.json()) == 1


def test_health_stays_unauthenticated(database_url: str) -> None:
    client = _client(database_url, token=TOKEN)
    assert client.get("/health").status_code == 200


def test_tauri_origin_preflight_is_allowed(database_url: str) -> None:
    client = _client(database_url, token=TOKEN, cors=True)
    response = client.options(
        "/v1/decks",
        headers={
            "Origin": "http://tauri.localhost",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://tauri.localhost"
