"""Hosted registration, login, logout, expiry, and rate limiting."""

from __future__ import annotations

import base64
import logging
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId
from sqlalchemy import update

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext, create_app_context
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.identity.passwords import hash_password
from fsrs_cards_api.infrastructure.identity.rate_limit import (
    FixedWindowRateLimiter,
    RateLimitPolicy,
)
from fsrs_cards_api.infrastructure.identity.tokens import revoke_all_tokens_for_user
from fsrs_cards_api.infrastructure.identity.users import (
    find_user_by_email,
    insert_user,
    update_password_hash,
)
from fsrs_cards_api.modules.identity.service import IdentitySettings

NOW = datetime(2026, 10, 31, 9, 0, tzinfo=UTC)
PASSWORD = "correct horse battery staple"
NEW_PASSWORD = "a different long password"


class MutableClock:
    def __init__(self, instant: datetime = NOW) -> None:
        self.instant = instant

    def now_utc(self) -> datetime:
        return self.instant

    def advance(self, delta: timedelta) -> None:
        self.instant += delta


def _settings(
    *,
    auth_mode: str = "bearer",
    registration: bool = True,
    ttl_hours: int = 720,
    login_max: int = 100,
    register_max: int = 100,
    min_length: int = 12,
    storage_key_secret: str | None = None,
) -> IdentitySettings:
    return IdentitySettings(
        auth_mode=auth_mode,
        registration_enabled=registration,
        token_ttl_hours=ttl_hours,
        password_min_length=min_length,
        login_policy=RateLimitPolicy(login_max, 900),
        register_policy=RateLimitPolicy(register_max, 3600),
        storage_key_secret=storage_key_secret,
    )


def _client(
    database_url: str,
    *,
    settings: IdentitySettings | None = None,
    clock: MutableClock | None = None,
    limiter: FixedWindowRateLimiter | None = None,
) -> tuple[AppContext, TestClient, MutableClock]:
    app_clock = clock or MutableClock()
    rate_limiter = limiter or FixedWindowRateLimiter(app_clock)
    context = create_app_context(
        database_url=database_url,
        environment="test",
        identity_settings=settings or _settings(),
        clock=app_clock,
        rate_limiter=rate_limiter,
    )
    return (
        context,
        TestClient(create_app(context), raise_server_exceptions=False),
        app_clock,
    )


def _bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _register(client: TestClient, email: str = "user@example.com") -> dict[str, object]:
    response = client.post(
        "/v1/auth/register",
        json={"email": email, "password": PASSWORD},
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_local_mode_disables_mutations(database_url: str) -> None:
    context, client, _clock = _client(
        database_url,
        settings=_settings(auth_mode="local"),
    )
    try:
        config = client.get("/v1/auth/config")
        assert config.status_code == 200
        assert config.json() == {
            "auth_mode": "local",
            "login_enabled": False,
            "registration_enabled": False,
            "password_min_length": 12,
        }

        me = client.get("/v1/auth/me")
        assert me.status_code == 200
        assert me.json()["is_local"] is True

        assert (
            client.post(
                "/v1/auth/login",
                json={"email": "user@example.com", "password": PASSWORD},
            ).status_code
            == 403
        )
        assert (
            client.post(
                "/v1/auth/register",
                json={"email": "user@example.com", "password": PASSWORD},
            ).status_code
            == 403
        )
        assert client.post("/v1/auth/logout").status_code == 403
    finally:
        context.dispose()


def test_validation_errors_do_not_echo_submitted_credentials(
    database_url: str,
) -> None:
    context, client, _clock = _client(database_url)
    try:
        secret = "x" * 1025
        response = client.post(
            "/v1/auth/login",
            json={"email": "user@example.com", "password": secret},
        )
        assert response.status_code == 422
        assert secret not in response.text
        details = response.json()["error"]["details"]
        assert details
        assert "input" not in details[0]
    finally:
        context.dispose()


def test_registration_login_me_and_logout(database_url: str) -> None:
    context, client, _clock = _client(database_url)
    try:
        token1 = _register(client, "User@Example.COM")
        assert token1["user"]["email"] == "user@example.com"  # type: ignore[index]
        assert token1["user"]["display_name"] == "user"  # type: ignore[index]
        assert token1["token_type"] == "bearer"
        expires = datetime.fromisoformat(
            str(token1["expires_at"]).replace("Z", "+00:00")
        )
        assert expires == NOW + timedelta(hours=720)

        raw1 = str(token1["access_token"])
        me = client.get("/v1/auth/me", headers=_bearer(raw1))
        assert me.status_code == 200
        assert me.json()["display_name"] == "user"
        assert client.get("/v1/decks", headers=_bearer(raw1)).status_code == 200

        login = client.post(
            "/v1/auth/login",
            json={"email": "USER@example.com", "password": PASSWORD},
        )
        assert login.status_code == 200, login.text
        raw2 = login.json()["access_token"]

        logout = client.post("/v1/auth/logout", headers=_bearer(raw1))
        assert logout.status_code == 204
        assert client.get("/v1/auth/me", headers=_bearer(raw1)).status_code == 401
        assert client.get("/v1/auth/me", headers=_bearer(raw2)).status_code == 200

        # Registration issued a token too, and it was revoked with token1 only.
        assert client.get("/v1/auth/me", headers=_bearer(raw2)).status_code == 200
    finally:
        context.dispose()


def test_duplicate_email_and_weak_password(database_url: str) -> None:
    context, client, _clock = _client(database_url)
    try:
        _register(client)
        duplicate = client.post(
            "/v1/auth/register",
            json={"email": "USER@EXAMPLE.COM", "password": PASSWORD},
        )
        assert duplicate.status_code == 409
        assert duplicate.json()["error"]["code"] == "email_taken"

        weak = client.post(
            "/v1/auth/register",
            json={"email": "other@example.com", "password": "short"},
        )
        assert weak.status_code == 422
        assert weak.json()["error"]["code"] == "weak_password"
        assert weak.json()["error"]["details"] == {"min_length": 12}
    finally:
        context.dispose()


def test_registration_disabled_but_login_still_works(database_url: str) -> None:
    context, client, _clock = _client(
        database_url,
        settings=_settings(registration=False),
    )
    try:
        register = client.post(
            "/v1/auth/register",
            json={"email": "user@example.com", "password": PASSWORD},
        )
        assert register.status_code == 403
        assert register.json()["error"]["code"] == "registration_disabled"

        user_id = UserId(uuid4())
        with context.session_factory() as session:
            insert_user(
                session,
                user_id=user_id,
                display_name="Seeded",
                email="seeded@example.com",
                password_hash=hash_password(PASSWORD),
                now=NOW,
            )
            session.commit()

        login = client.post(
            "/v1/auth/login",
            json={"email": "seeded@example.com", "password": PASSWORD},
        )
        assert login.status_code == 200, login.text
    finally:
        context.dispose()


def test_generic_invalid_credentials_and_inactive_users(database_url: str) -> None:
    context, client, _clock = _client(database_url)
    try:
        token = _register(client)
        raw = str(token["access_token"])

        unknown = client.post(
            "/v1/auth/login",
            json={"email": "nobody@example.com", "password": PASSWORD},
        )
        wrong = client.post(
            "/v1/auth/login",
            json={"email": "user@example.com", "password": "wrong password"},
        )
        assert unknown.status_code == wrong.status_code == 401
        assert unknown.json()["error"]["code"] == "invalid_credentials"
        assert wrong.json()["error"]["code"] == "invalid_credentials"
        assert unknown.json()["error"]["message"] == wrong.json()["error"]["message"]

        with context.session_factory() as session:
            session.execute(
                update(users)
                .where(users.c.email == "user@example.com")
                .values(is_active=False)
            )
            session.commit()

        assert (
            client.post(
                "/v1/auth/login",
                json={"email": "user@example.com", "password": PASSWORD},
            ).status_code
            == 401
        )
        assert client.get("/v1/auth/me", headers=_bearer(raw)).status_code == 401
    finally:
        context.dispose()


def test_expired_tokens_are_rejected(database_url: str) -> None:
    context, client, clock = _client(
        database_url,
        settings=_settings(ttl_hours=1),
    )
    try:
        token = _register(client)
        raw = str(token["access_token"])
        assert client.get("/v1/auth/me", headers=_bearer(raw)).status_code == 200
        clock.advance(timedelta(hours=2))
        assert client.get("/v1/auth/me", headers=_bearer(raw)).status_code == 401
    finally:
        context.dispose()


def test_missing_and_malformed_credentials(database_url: str) -> None:
    context, client, _clock = _client(database_url)
    try:
        assert client.get("/v1/auth/me").status_code == 401
        assert (
            client.get(
                "/v1/auth/me",
                headers={"Authorization": "Token abc"},
            ).status_code
            == 401
        )
        assert (
            client.get(
                "/v1/auth/me",
                headers={"Authorization": "Bearer not-a-token"},
            ).status_code
            == 401
        )
    finally:
        context.dispose()


def test_login_rate_limit_and_window_rollover(database_url: str) -> None:
    context, client, clock = _client(
        database_url,
        settings=_settings(login_max=2),
    )
    try:
        _register(client)
        wrong = {"email": "user@example.com", "password": "wrong password"}
        assert client.post("/v1/auth/login", json=wrong).status_code == 401
        assert client.post("/v1/auth/login", json=wrong).status_code == 401

        limited = client.post(
            "/v1/auth/login",
            json={"email": "user@example.com", "password": PASSWORD},
        )
        assert limited.status_code == 429
        assert limited.json()["error"]["code"] == "rate_limited"
        assert limited.headers["retry-after"] == "900"

        clock.advance(timedelta(seconds=900))
        assert (
            client.post(
                "/v1/auth/login",
                json={"email": "user@example.com", "password": PASSWORD},
            ).status_code
            == 200
        )
    finally:
        context.dispose()


def test_register_rate_limit(database_url: str) -> None:
    context, client, _clock = _client(
        database_url,
        settings=_settings(register_max=2),
    )
    try:
        _register(client, "one@example.com")
        _register(client, "two@example.com")
        limited = client.post(
            "/v1/auth/register",
            json={"email": "three@example.com", "password": PASSWORD},
        )
        assert limited.status_code == 429
        assert limited.json()["error"]["code"] == "rate_limited"
    finally:
        context.dispose()


def test_password_reset_primitives_revoke_all_tokens(database_url: str) -> None:
    context, client, _clock = _client(database_url)
    try:
        token = _register(client)
        raw = str(token["access_token"])
        with context.session_factory() as session:
            user = find_user_by_email(session, "user@example.com")
            assert user is not None
            update_password_hash(
                session,
                user.user_id,
                hash_password(NEW_PASSWORD),
                now=NOW,
            )
            revoked = revoke_all_tokens_for_user(session, user.user_id, now=NOW)
            session.commit()
        assert revoked == 1

        assert client.get("/v1/auth/me", headers=_bearer(raw)).status_code == 401
        assert (
            client.post(
                "/v1/auth/login",
                json={"email": "user@example.com", "password": PASSWORD},
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/v1/auth/login",
                json={"email": "user@example.com", "password": NEW_PASSWORD},
            ).status_code
            == 200
        )
    finally:
        context.dispose()


def test_storage_key_is_stable_and_account_scoped(database_url: str) -> None:
    context, client, _clock = _client(
        database_url,
        settings=_settings(storage_key_secret="s" * 40),
    )
    try:
        first = _register(client, "first@example.com")
        second = _register(client, "second@example.com")
        first_token = str(first["access_token"])
        second_token = str(second["access_token"])

        first_key = client.get(
            "/v1/auth/storage-key", headers=_bearer(first_token)
        )
        assert first_key.status_code == 200, first_key.text
        assert first_key.headers["cache-control"] == "no-store"
        body = first_key.json()
        assert body["version"] == 1
        raw = base64.urlsafe_b64decode(body["key"])
        assert len(raw) == 32
        assert (
            client.get("/v1/auth/storage-key", headers=_bearer(first_token)).json()[
                "key"
            ]
            == body["key"]
        )
        second_body = client.get(
            "/v1/auth/storage-key", headers=_bearer(second_token)
        ).json()
        assert second_body["key"] != body["key"]
    finally:
        context.dispose()


def test_storage_key_is_unavailable_without_a_secret(database_url: str) -> None:
    context, client, _clock = _client(database_url, settings=_settings())
    try:
        registered = _register(client)
        token = str(registered["access_token"])
        response = client.get("/v1/auth/storage-key", headers=_bearer(token))
        assert response.status_code == 503
        assert response.json()["error"]["message"] == "storage_key_unavailable"
    finally:
        context.dispose()


def test_short_storage_secret_is_rejected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("STORAGE_KEY_SECRET", "too-short")
    with pytest.raises(ValueError, match="at least 32 bytes"):
        IdentitySettings.from_env("bearer")


def test_bearer_mode_warns_when_storage_secret_is_unset(
    database_url: str,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.WARNING, logger="fsrs_cards_api.composition")
    context, _client_, _clock = _client(database_url, settings=_settings())
    try:
        assert any(
            "STORAGE_KEY_SECRET is unset" in record.getMessage()
            for record in caplog.records
        )
    finally:
        context.dispose()
