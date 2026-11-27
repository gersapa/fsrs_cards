"""Hosted email/password identity service."""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.identity.passwords import (
    dummy_password_hash,
    hash_password,
    needs_rehash,
    validate_password_strength,
    verify_password,
)
from fsrs_cards_api.infrastructure.identity.rate_limit import (
    FixedWindowRateLimiter,
    RateLimitPolicy,
)
from fsrs_cards_api.infrastructure.identity.tokens import (
    ApiTokenPrincipal,
    create_api_token,
    revoke_api_token,
)
from fsrs_cards_api.infrastructure.identity.users import (
    UserRecord,
    find_user_by_email,
    find_user_by_id,
    insert_user,
    normalize_email,
    update_password_hash,
)
from fsrs_cards_api.shared.errors import ApiError

_DEFAULT_DISPLAY_NAME = "Learner"


@dataclass(frozen=True)
class IdentitySettings:
    auth_mode: str
    registration_enabled: bool
    token_ttl_hours: int
    password_min_length: int
    login_policy: RateLimitPolicy
    register_policy: RateLimitPolicy
    storage_key_secret: str | None = None

    def __post_init__(self) -> None:
        if self.auth_mode not in ("local", "bearer"):
            raise ValueError("auth_mode must be 'local' or 'bearer'")
        if self.token_ttl_hours <= 0:
            raise ValueError("AUTH_TOKEN_TTL_HOURS must be positive")
        if self.password_min_length < 8:
            raise ValueError("PASSWORD_MIN_LENGTH must be at least 8")

    @classmethod
    def from_env(cls, auth_mode: str) -> IdentitySettings:
        return cls(
            auth_mode=auth_mode,
            registration_enabled=_env_bool("REGISTRATION_ENABLED", False),
            token_ttl_hours=_env_int("AUTH_TOKEN_TTL_HOURS", 720, minimum=1),
            password_min_length=_env_int("PASSWORD_MIN_LENGTH", 12, minimum=8),
            login_policy=RateLimitPolicy(
                max_attempts=_env_int("LOGIN_MAX_ATTEMPTS", 10, minimum=1),
                window_seconds=_env_int(
                    "LOGIN_WINDOW_MINUTES", 15, minimum=1
                )
                * 60,
            ),
            register_policy=RateLimitPolicy(
                max_attempts=_env_int("REGISTER_MAX_ATTEMPTS", 5, minimum=1),
                window_seconds=_env_int(
                    "REGISTER_WINDOW_MINUTES", 60, minimum=1
                )
                * 60,
            ),
            storage_key_secret=_env_storage_secret("STORAGE_KEY_SECRET"),
        )


@dataclass(frozen=True)
class UserProfile:
    user_id: UserId
    display_name: str
    email: str | None
    is_local: bool


@dataclass(frozen=True)
class AuthToken:
    access_token: str
    token_type: str
    expires_at: datetime
    user: UserProfile


@dataclass(frozen=True)
class AuthConfig:
    auth_mode: str
    login_enabled: bool
    registration_enabled: bool
    password_min_length: int


class IdentityService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        clock: Clock,
        settings: IdentitySettings,
        limiter: FixedWindowRateLimiter,
    ) -> None:
        self._session_factory = session_factory
        self._clock = clock
        self._settings = settings
        self._limiter = limiter

    def config(self) -> AuthConfig:
        login_enabled = self._settings.auth_mode == "bearer"
        return AuthConfig(
            auth_mode=self._settings.auth_mode,
            login_enabled=login_enabled,
            registration_enabled=(
                login_enabled and self._settings.registration_enabled
            ),
            password_min_length=self._settings.password_min_length,
        )

    def storage_key(self, user_id: UserId) -> str | None:
        """Per-account key for sealing browser storage; None when unconfigured.

        Derived with HMAC-SHA256 so the server need not store a key per user.
        The domain prefix keeps this derivation separate from token hashes.
        """
        secret = self._settings.storage_key_secret
        if not secret:
            return None
        digest = hmac.new(
            secret.encode("utf-8"),
            f"browser-storage:{user_id}".encode("ascii"),
            hashlib.sha256,
        ).digest()
        return base64.urlsafe_b64encode(digest).decode("ascii")

    # -- flows -------------------------------------------------------------

    def register(
        self,
        *,
        email: str,
        password: str,
        display_name: str | None,
        client_ip: str,
    ) -> AuthToken:
        self._require_bearer()
        if not self._settings.registration_enabled:
            raise ApiError(403, "registration_disabled", "Registration is disabled.")

        normalized = normalize_email(email)
        self._limit(
            [f"register:{client_ip}", f"register:{client_ip}:{normalized}"],
            self._settings.register_policy,
        )
        try:
            validate_password_strength(
                password,
                self._settings.password_min_length,
            )
        except ValueError as exc:
            raise ApiError(
                422,
                "weak_password",
                str(exc),
                details={"min_length": self._settings.password_min_length},
            ) from exc

        name = (display_name or "").strip() or normalized.split("@", 1)[0]
        name = name.strip()[:200] or _DEFAULT_DISPLAY_NAME
        password_hash = hash_password(password)
        now = self._clock.now_utc()
        expires_at = now + timedelta(hours=self._settings.token_ttl_hours)
        user_id = UserId(uuid4())

        with self._session_factory() as session:
            if find_user_by_email(session, normalized) is not None:
                raise ApiError(
                    409,
                    "email_taken",
                    "An account with this email already exists.",
                )
            try:
                insert_user(
                    session,
                    user_id=user_id,
                    display_name=name,
                    email=normalized,
                    password_hash=password_hash,
                    now=now,
                )
                _token_id, raw = create_api_token(
                    session,
                    user_id,
                    label="login",
                    now=now,
                    expires_at=expires_at,
                )
                session.commit()
            except IntegrityError as exc:
                session.rollback()
                raise ApiError(
                    409,
                    "email_taken",
                    "An account with this email already exists.",
                ) from exc

        profile = UserProfile(
            user_id=user_id,
            display_name=name,
            email=normalized,
            is_local=False,
        )
        return AuthToken(
            access_token=raw,
            token_type="bearer",
            expires_at=expires_at,
            user=profile,
        )

    def login(
        self,
        *,
        email: str,
        password: str,
        client_ip: str,
    ) -> AuthToken:
        self._require_bearer()
        normalized = normalize_email(email)
        self._limit(
            [f"login:{client_ip}", f"login:{client_ip}:{normalized}"],
            self._settings.login_policy,
        )
        now = self._clock.now_utc()
        expires_at = now + timedelta(hours=self._settings.token_ttl_hours)

        with self._session_factory() as session:
            user = find_user_by_email(session, normalized)
            stored_hash = user.password_hash if user is not None else None
            valid = verify_password(
                password,
                stored_hash or dummy_password_hash(),
            )
            if user is None or not user.is_active or stored_hash is None or not valid:
                raise ApiError(
                    401,
                    "invalid_credentials",
                    "Email or password is incorrect.",
                )

            if needs_rehash(stored_hash):
                update_password_hash(
                    session,
                    user.user_id,
                    hash_password(password),
                    now=now,
                )
            _token_id, raw = create_api_token(
                session,
                user.user_id,
                label="login",
                now=now,
                expires_at=expires_at,
            )
            session.commit()

        return AuthToken(
            access_token=raw,
            token_type="bearer",
            expires_at=expires_at,
            user=_profile(user),
        )

    def me(self, user_id: UserId) -> UserProfile:
        with self._session_factory() as session:
            user = find_user_by_id(session, user_id)
        if user is None or not user.is_active:
            raise ApiError(
                401,
                "unauthorized",
                "A valid bearer token is required.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return _profile(user)

    def logout(
        self,
        principal: ApiTokenPrincipal,
        *,
        now: datetime | None = None,
    ) -> None:
        self._require_bearer()
        if principal.token_id is None:
            raise ApiError(
                403,
                "auth_unavailable",
                "Email/password authentication is only available in bearer mode.",
            )
        with self._session_factory() as session:
            revoke_api_token(
                session,
                principal.user_id,
                principal.token_id,
                now=now or self._clock.now_utc(),
            )
            session.commit()

    # -- helpers -----------------------------------------------------------

    def _require_bearer(self) -> None:
        if self._settings.auth_mode != "bearer":
            raise ApiError(
                403,
                "auth_unavailable",
                "Email/password authentication is only available in bearer mode.",
            )

    def _limit(
        self,
        keys: list[str],
        policy: RateLimitPolicy,
    ) -> None:
        result = self._limiter.consume(keys, policy)
        if result.allowed:
            return
        raise ApiError(
            429,
            "rate_limited",
            "Too many attempts. Try again later.",
            details={"retry_after_seconds": result.retry_after_seconds},
            headers={"Retry-After": str(result.retry_after_seconds)},
        )


def _profile(user: UserRecord) -> UserProfile:
    return UserProfile(
        user_id=user.user_id,
        display_name=user.display_name,
        email=user.email,
        is_local=user.is_local,
    )


def _env_bool(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


def _env_int(name: str, default: int, *, minimum: int) -> int:
    value = os.environ.get(name)
    if value is None:
        return default
    try:
        parsed = int(value)
    except ValueError as exc:
        raise ValueError(f"{name} must be an integer") from exc
    if parsed < minimum:
        raise ValueError(f"{name} must be at least {minimum}")
    return parsed


def _env_storage_secret(name: str) -> str | None:
    value = os.environ.get(name)
    if not value:
        return None
    if len(value.encode("utf-8")) < 32:
        raise ValueError(f"{name} must be at least 32 bytes")
    return value
