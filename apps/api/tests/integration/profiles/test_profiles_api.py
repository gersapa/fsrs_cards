"""Local desktop profile lock, password, and rename endpoints."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from fastapi.testclient import TestClient
from fsrs_core.kernel.clock import SystemClock

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext, create_app_context
from fsrs_cards_api.modules.identity.service import IdentitySettings

PASSWORD = "local-password-1"
NEW_PASSWORD = "local-password-2"


def _context(
    database_url: str,
    *,
    token: str | None = None,
    archive_dir: Path | None = None,
) -> AppContext:
    return create_app_context(
        database_url=database_url,
        environment="test",
        local_api_token=token,
        clock=SystemClock(),
        profile_archive_dir=archive_dir,
    )


def _client(context: AppContext) -> TestClient:
    return TestClient(create_app(context), raise_server_exceptions=False)


def test_status_starts_unlocked_without_a_password(database_url: str) -> None:
    context = _context(database_url)
    try:
        client = _client(context)
        response = client.get("/v1/profiles/status")
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["display_name"] == "Local user"
        assert body["locked"] is False
        assert body["has_password"] is False
        assert body["password_min_length"] == 8
        assert client.get("/v1/auth/me").status_code == 200
    finally:
        context.dispose()


def test_password_locks_the_next_process_and_unlock_restores_access(
    database_url: str,
) -> None:
    first = _context(database_url)
    try:
        client = _client(first)
        response = client.put(
            "/v1/profiles/password",
            json={"new_password": PASSWORD},
        )
        assert response.status_code == 200, response.text
        assert response.json()["has_password"] is True
        assert response.json()["locked"] is False
    finally:
        first.dispose()

    second = _context(database_url)
    try:
        client = _client(second)
        status = client.get("/v1/profiles/status")
        assert status.status_code == 200
        assert status.json()["locked"] is True
        assert status.json()["has_password"] is True
        assert client.get("/v1/auth/me").status_code == 423

        wrong = client.post(
            "/v1/profiles/unlock",
            json={"password": "not-the-password"},
        )
        assert wrong.status_code == 401
        assert wrong.json()["error"]["code"] == "invalid_password"

        unlocked = client.post(
            "/v1/profiles/unlock",
            json={"password": PASSWORD},
        )
        assert unlocked.status_code == 200, unlocked.text
        assert unlocked.json()["locked"] is False
        assert client.get("/v1/auth/me").status_code == 200
    finally:
        second.dispose()


def test_change_and_remove_password_requires_the_current_password(
    database_url: str,
) -> None:
    context = _context(database_url)
    try:
        client = _client(context)
        assert (
            client.put(
                "/v1/profiles/password",
                json={"new_password": PASSWORD},
            ).status_code
            == 200
        )

        wrong = client.put(
            "/v1/profiles/password",
            json={
                "current_password": "wrong",
                "new_password": NEW_PASSWORD,
            },
        )
        assert wrong.status_code == 403
        assert wrong.json()["error"]["code"] == "invalid_password"

        changed = client.put(
            "/v1/profiles/password",
            json={
                "current_password": PASSWORD,
                "new_password": NEW_PASSWORD,
            },
        )
        assert changed.status_code == 200, changed.text

        weak = client.put(
            "/v1/profiles/password",
            json={
                "current_password": NEW_PASSWORD,
                "new_password": "short",
            },
        )
        assert weak.status_code == 422
        assert weak.json()["error"]["code"] == "weak_password"

        removed = client.post(
            "/v1/profiles/password/remove",
            json={"current_password": NEW_PASSWORD},
        )
        assert removed.status_code == 200, removed.text
        assert removed.json()["has_password"] is False
        assert removed.json()["locked"] is False

        missing = client.post(
            "/v1/profiles/password/remove",
            json={"current_password": NEW_PASSWORD},
        )
        assert missing.status_code == 409
        assert missing.json()["error"]["code"] == "password_not_set"
    finally:
        context.dispose()


def test_rename_updates_the_display_name_and_is_password_gated(
    database_url: str,
) -> None:
    context = _context(database_url)
    try:
        client = _client(context)
        renamed = client.post("/v1/profiles/rename", json={"name": "Ana"})
        assert renamed.status_code == 200, renamed.text
        assert renamed.json()["display_name"] == "Ana"

        assert (
            client.put(
                "/v1/profiles/password",
                json={"new_password": PASSWORD},
            ).status_code
            == 200
        )
        blocked = client.post("/v1/profiles/rename", json={"name": "Bea"})
        assert blocked.status_code == 403
        allowed = client.post(
            "/v1/profiles/rename",
            json={"name": "Bea", "current_password": PASSWORD},
        )
        assert allowed.status_code == 200, allowed.text
        assert allowed.json()["display_name"] == "Bea"
    finally:
        context.dispose()


def test_unlock_is_rate_limited(database_url: str) -> None:
    first = _context(database_url)
    try:
        client = _client(first)
        assert (
            client.put(
                "/v1/profiles/password",
                json={"new_password": PASSWORD},
            ).status_code
            == 200
        )
    finally:
        first.dispose()

    second = _context(database_url)
    try:
        client = _client(second)
        for _ in range(10):
            assert (
                client.post(
                    "/v1/profiles/unlock",
                    json={"password": "wrong"},
                ).status_code
                == 401
            )
        limited = client.post(
            "/v1/profiles/unlock",
            json={"password": "wrong"},
        )
        assert limited.status_code == 429
        assert limited.headers["Retry-After"]
    finally:
        second.dispose()


def test_profile_endpoints_require_the_local_launch_token(
    database_url: str,
) -> None:
    context = _context(database_url, token="launch-token")
    try:
        client = _client(context)
        assert client.get("/v1/profiles/status").status_code == 401
        response = client.get(
            "/v1/profiles/status",
            headers={"Authorization": "Bearer launch-token"},
        )
        assert response.status_code == 200
    finally:
        context.dispose()


def test_hosted_mode_does_not_mount_profile_routes(database_url: str) -> None:
    context = create_app_context(
        database_url=database_url,
        environment="test",
        identity_settings=IdentitySettings.from_env("bearer"),
    )
    try:
        client = _client(context)
        assert client.get("/v1/profiles/status").status_code == 404
    finally:
        context.dispose()


def _sibling_archive_dir(tmp_path: Path) -> Path:
    # The test library is not under profiles/<id>, so keep the archive folder a
    # sibling to represent the production layout.
    return tmp_path.parent / f"{tmp_path.name}-profile-archives"


def test_delete_prepare_archives_outside_the_profile(database_url: str, tmp_path: Path) -> None:
    archive_dir = _sibling_archive_dir(tmp_path)
    context = _context(database_url, archive_dir=archive_dir)
    try:
        client = _client(context)
        assert (
            client.put(
                "/v1/profiles/password",
                json={"new_password": PASSWORD},
            ).status_code
            == 200
        )

        response = client.post(
            "/v1/profiles/delete/prepare",
            json={"password": PASSWORD},
        )
        assert response.status_code == 200, response.text
        body = response.json()
        backup = Path(body["backup_path"])
        assert backup.is_dir()
        assert (backup / "library.sqlite").is_file()
        assert archive_dir in backup.parents

        authorization = json.loads(
            (
                Path(context.library_file or "").parent
                / ".delete-authorization.json"
            ).read_text(encoding="utf-8")
        )
        assert authorization["token"] == body["token"]
        assert authorization["archive_path"] == body["backup_path"]
        assert authorization["expires_at_unix"] == body["expires_at_unix"]

        wrong = client.post(
            "/v1/profiles/delete/prepare",
            json={"password": "wrong"},
        )
        assert wrong.status_code == 403
        assert wrong.json()["error"]["code"] == "invalid_password"
    finally:
        context.dispose()
        shutil.rmtree(archive_dir, ignore_errors=True)


def test_delete_prepare_refuses_an_archive_inside_the_profile(database_url: str, tmp_path: Path) -> None:
    context = _context(database_url, archive_dir=tmp_path / "inside")
    try:
        client = _client(context)
        response = client.post("/v1/profiles/delete/prepare", json={})
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "archive_unavailable"
    finally:
        context.dispose()


def test_delete_prepare_needs_no_password_when_none_is_set(database_url: str, tmp_path: Path) -> None:
    archive_dir = _sibling_archive_dir(tmp_path)
    context = _context(database_url, archive_dir=archive_dir)
    try:
        client = _client(context)
        response = client.post("/v1/profiles/delete/prepare", json={})
        assert response.status_code == 200, response.text
        assert Path(response.json()["backup_path"]).is_dir()
    finally:
        context.dispose()
        shutil.rmtree(archive_dir, ignore_errors=True)
