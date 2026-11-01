"""Hosted identity parity on PostgreSQL."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId
from sqlalchemy import delete, text

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.identity.rate_limit import RateLimitPolicy
from fsrs_cards_api.infrastructure.identity.tokens import (
    api_tokens,
    create_api_token,
)
from fsrs_cards_api.modules.identity.service import IdentitySettings
from tests.integration.postgres.conftest import PgStore

PASSWORD = "correct horse battery staple"


def _settings() -> IdentitySettings:
    return IdentitySettings(
        auth_mode="bearer",
        registration_enabled=True,
        token_ttl_hours=720,
        password_min_length=12,
        login_policy=RateLimitPolicy(100, 900),
        register_policy=RateLimitPolicy(100, 3600),
    )


def test_identity_columns_and_index_on_postgres(pg_store: PgStore) -> None:
    with pg_store.engine.connect() as connection:
        user_columns = {
            row[0]
            for row in connection.execute(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name = 'users'"
                )
            )
        }
        token_columns = {
            row[0]
            for row in connection.execute(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name = 'api_tokens'"
                )
            )
        }
        indexes = {
            row[0]
            for row in connection.execute(
                text(
                    "SELECT indexname FROM pg_indexes "
                    "WHERE tablename = 'users'"
                )
            )
        }
    assert {"email", "password_hash", "is_active"} <= user_columns
    assert "expires_at" in token_columns
    assert "uq_users_email" in indexes


def test_register_login_logout_on_postgres(pg_store: PgStore) -> None:
    context = create_app_context(
        database_url=pg_store.url,
        environment="test",
        identity_settings=_settings(),
    )
    client = TestClient(create_app(context), raise_server_exceptions=False)
    user_id: UserId | None = None
    try:
        registered = client.post(
            "/v1/auth/register",
            json={"email": "pg-user@example.com", "password": PASSWORD},
        )
        assert registered.status_code == 201, registered.text
        token = registered.json()["access_token"]
        user_id = UserId(registered.json()["user"]["user_id"])

        duplicate = client.post(
            "/v1/auth/register",
            json={"email": "PG-USER@example.com", "password": PASSWORD},
        )
        assert duplicate.status_code == 409

        login = client.post(
            "/v1/auth/login",
            json={"email": "pg-user@example.com", "password": PASSWORD},
        )
        assert login.status_code == 200
        second_token = login.json()["access_token"]
        wrong = client.post(
            "/v1/auth/login",
            json={"email": "pg-user@example.com", "password": "wrong password"},
        )
        assert wrong.status_code == 401

        # Logout is protected but does not bootstrap app defaults, keeping this
        # suite independent of the store-contract reset.
        logout = client.post(
            "/v1/auth/logout",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert logout.status_code == 204
        assert (
            client.post(
                "/v1/auth/logout",
                headers={"Authorization": f"Bearer {token}"},
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/v1/auth/logout",
                headers={"Authorization": f"Bearer {second_token}"},
            ).status_code
            == 204
        )

        with context.session_factory() as session:
            _token_id, expired = create_api_token(
                session,
                user_id,
                label="expired",
                now=datetime.now(UTC),
                expires_at=datetime.now(UTC) - timedelta(hours=1),
            )
            session.commit()
        assert (
            client.post(
                "/v1/auth/logout",
                headers={"Authorization": f"Bearer {expired}"},
            ).status_code
            == 401
        )
    finally:
        if user_id is not None:
            with context.session_factory() as session:
                session.execute(
                    delete(api_tokens).where(api_tokens.c.user_id == user_id)
                )
                session.execute(delete(users).where(users.c.user_id == user_id))
                session.commit()
        context.dispose()
