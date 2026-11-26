"""Bearer authentication, token revocation, and cross-user isolation."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.identity.tokens import (
    create_api_token,
    revoke_api_token,
)

NOW = datetime.now(UTC)


def _bearer_client(database_url: str) -> tuple[object, TestClient, UserId, str]:
    context = create_app_context(
        database_url=database_url,
        environment="test",
        auth_mode="bearer",
    )
    alice = UserId(uuid4())
    with context.session_factory() as session:
        session.execute(
            insert(users).values(
                user_id=alice,
                display_name="Alice",
                is_local=False,
                created_at=NOW,
                updated_at=NOW,
            )
        )
        _token_id, token = create_api_token(
            session,
            alice,
            label="alice",
            now=NOW,
        )
        session.commit()
    return context, TestClient(create_app(context), raise_server_exceptions=False), alice, token


def test_bearer_mode_requires_a_valid_token(database_url: str) -> None:
    context, client, _alice, token = _bearer_client(database_url)
    try:
        missing = client.get("/v1/decks")
        assert missing.status_code == 401
        assert missing.json()["error"]["code"] == "unauthorized"

        invalid = client.get(
            "/v1/decks",
            headers={"Authorization": "Bearer not-a-token"},
        )
        assert invalid.status_code == 401

        ok = client.get(
            "/v1/decks",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert ok.status_code == 200
        assert len(ok.json()) == 1
    finally:
        context.dispose()


def test_tokens_are_user_scoped_and_revocable(database_url: str) -> None:
    context = create_app_context(
        database_url=database_url,
        environment="test",
        auth_mode="bearer",
    )
    alice = UserId(uuid4())
    bob = UserId(uuid4())
    with context.session_factory() as session:
        for user_id, name in ((alice, "Alice"), (bob, "Bob")):
            session.execute(
                insert(users).values(
                    user_id=user_id,
                    display_name=name,
                    is_local=False,
                    created_at=NOW,
                    updated_at=NOW,
                )
            )
        alice_token_id, alice_token = create_api_token(
            session,
            alice,
            label="alice",
            now=NOW,
        )
        _bob_id, bob_token = create_api_token(session, bob, label="bob", now=NOW)
        session.commit()
    client = TestClient(create_app(context), raise_server_exceptions=False)
    a_headers = {"Authorization": f"Bearer {alice_token}"}
    b_headers = {"Authorization": f"Bearer {bob_token}"}
    try:
        deck = client.get("/v1/decks", headers=a_headers).json()[0]
        created = client.post(
            "/v1/notes",
            headers=a_headers,
            json={
                "note_type": "basic",
                "deck_id": deck["deck_id"],
                "fields": {"front": "Alice only", "back": "A"},
            },
        )
        assert created.status_code == 201, created.text

        assert len(client.get("/v1/notes", headers=a_headers).json()["items"]) == 1
        assert client.get("/v1/notes", headers=b_headers).json()["items"] == []

        with context.session_factory() as session:
            revoke_api_token(session, alice, alice_token_id, now=NOW)
            session.commit()
        rejected = client.get("/v1/decks", headers=a_headers)
        assert rejected.status_code == 401
        assert client.get("/v1/decks", headers=b_headers).status_code == 200
    finally:
        context.dispose()


def test_cors_origins_are_configurable(database_url: str) -> None:
    context = create_app_context(
        database_url=database_url,
        environment="test",
        auth_mode="local",
        cors_origins=("https://app.example",),
    )
    client = TestClient(create_app(context), raise_server_exceptions=False)
    try:
        response = client.get(
            "/health",
            headers={"Origin": "https://app.example"},
        )
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == "https://app.example"
    finally:
        context.dispose()


def test_invalid_auth_mode_is_rejected(database_url: str) -> None:
    with pytest.raises(ValueError):
        create_app_context(
            database_url=database_url,
            environment="test",
            auth_mode="magic",
        )
