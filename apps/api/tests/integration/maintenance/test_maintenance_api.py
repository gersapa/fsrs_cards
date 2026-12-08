"""Backup listing/creation, settings, portable copies, and local-mode auth."""

from __future__ import annotations

import sqlite3
from dataclasses import replace
from pathlib import Path

from fastapi.testclient import TestClient

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext, create_app_context
from tests.support import sqlite_url, upgrade


def test_bearer_mode_does_not_expose_whole_library_backups(tmp_path: Path) -> None:
    url = sqlite_url(tmp_path / "library.sqlite")
    upgrade(url)
    context = create_app_context(
        database_url=url,
        environment="test",
        auth_mode="bearer",
    )
    try:
        assert context.maintenance_service.supported is False
    finally:
        context.dispose()


def test_backup_api_round_trip(client: TestClient) -> None:
    listing = client.get("/v1/maintenance/backups")
    assert listing.status_code == 200
    body = listing.json()
    assert body["supported"] is True
    assert body["library_path"].endswith("library.sqlite")
    assert body["backup_dir"].endswith("backups")
    assert body["settings"] == {
        "directory": None,
        "auto_interval_minutes": 30,
        "recent_count": 10,
        "daily_count": 7,
        "weekly_count": 4,
        "monthly_count": 6,
        "directory_available": True,
    }
    assert body["backups"] == []
    assert body["disk_usage_bytes"] == 0

    created = client.post(
        "/v1/maintenance/backups",
        json={"reason": "manual"},
    )
    assert created.status_code == 201, created.text
    entry = created.json()
    assert entry["reason"] == "manual"
    assert entry["schema_version"] == 66
    assert entry["size_bytes"] > 0
    assert entry["name"].endswith(".sqlite")
    assert entry["media_format"] == "current"
    assert entry["media_blob_count"] == 0
    assert Path(entry["path"]).is_file()

    refreshed = client.get("/v1/maintenance/backups").json()
    assert [item["name"] for item in refreshed["backups"]] == [entry["name"]]


def test_invalid_reason_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/v1/maintenance/backups",
        json={"reason": "daily"},
    )
    assert response.status_code == 422


def test_backup_settings_choose_a_folder_and_retention(
    client: TestClient,
    tmp_path: Path,
) -> None:
    destination = tmp_path / "portable backups"
    updated = client.put(
        "/v1/maintenance/backups/settings",
        json={"directory": str(destination), "auto_interval_minutes": 30, "recent_count": 4, "daily_count": 7, "weekly_count": 4, "monthly_count": 6},
    )
    assert updated.status_code == 200, updated.text
    body = updated.json()
    assert body["directory"] == str(destination.resolve())
    assert body["recent_count"] == 4
    assert body["directory_available"] is True
    assert body["backup_dir"] == str(destination.resolve())
    assert body["pruned_count"] == 0

    created = client.post(
        "/v1/maintenance/backups",
        json={"reason": "manual"},
    )
    assert created.status_code == 201, created.text
    entry = created.json()
    assert Path(entry["path"]).parent == destination.resolve()
    assert Path(entry["path"]).is_file()

    listing = client.get("/v1/maintenance/backups").json()
    assert listing["backup_dir"] == str(destination.resolve())
    assert listing["settings"] == {
        "directory": str(destination.resolve()),
        "auto_interval_minutes": 30,
        "recent_count": 4,
        "daily_count": 7,
        "weekly_count": 4,
        "monthly_count": 6,
        "directory_available": True,
    }

    reset = client.put(
        "/v1/maintenance/backups/settings",
        json={"directory": None, "auto_interval_minutes": 30, "recent_count": 10, "daily_count": 7, "weekly_count": 4, "monthly_count": 6},
    )
    assert reset.status_code == 200
    assert reset.json()["directory"] is None
    assert reset.json()["backup_dir"].endswith("backups")
    assert (destination / entry["name"]).is_file()


def test_backup_settings_validation(client: TestClient, tmp_path: Path) -> None:
    missing_directory = client.put(
        "/v1/maintenance/backups/settings",
        json={"auto_interval_minutes": 30, "recent_count": 10, "daily_count": 7, "weekly_count": 4, "monthly_count": 6},
    )
    assert missing_directory.status_code == 422

    too_low = client.put(
        "/v1/maintenance/backups/settings",
        json={"directory": None, "auto_interval_minutes": 30, "recent_count": 0, "daily_count": 7, "weekly_count": 4, "monthly_count": 6},
    )
    assert too_low.status_code == 422

    relative = client.put(
        "/v1/maintenance/backups/settings",
        json={"directory": "relative/backups", "auto_interval_minutes": 30, "recent_count": 10, "daily_count": 7, "weekly_count": 4, "monthly_count": 6},
    )
    assert relative.status_code == 422
    assert relative.json()["error"]["code"] == "invalid_backup_request"

    not_a_folder = tmp_path / "a-file"
    not_a_folder.write_text("x", encoding="utf-8")
    file_response = client.put(
        "/v1/maintenance/backups/settings",
        json={"directory": str(not_a_folder), "auto_interval_minutes": 30, "recent_count": 10, "daily_count": 7, "weekly_count": 4, "monthly_count": 6},
    )
    assert file_response.status_code == 422
    assert file_response.json()["error"]["code"] == "invalid_backup_request"


def test_missing_custom_folder_is_reported(
    client: TestClient,
    tmp_path: Path,
) -> None:
    destination = tmp_path / "soon-gone"
    saved = client.put(
        "/v1/maintenance/backups/settings",
        json={"directory": str(destination), "auto_interval_minutes": 30, "recent_count": 10, "daily_count": 7, "weekly_count": 4, "monthly_count": 6},
    )
    assert saved.status_code == 200
    destination.rmdir()

    listing = client.get("/v1/maintenance/backups").json()
    assert listing["settings"]["directory"] == str(destination.resolve())
    assert listing["settings"]["directory_available"] is False
    assert listing["backups"] == []


def test_lowering_retention_prunes_daily_snapshots(
    context: AppContext,
    client: TestClient,
) -> None:
    service = context.maintenance_service
    user = context.local_profile_id()
    for _ in range(4):
        service.create(user, "daily")

    lowered = client.put(
        "/v1/maintenance/backups/settings",
        json={"directory": None, "auto_interval_minutes": 30, "recent_count": 2, "daily_count": 0, "weekly_count": 0, "monthly_count": 0},
    )
    assert lowered.status_code == 200, lowered.text
    assert lowered.json()["pruned_count"] == 2
    entries, _directory, _settings, _disk, _tiers = service.list_backups(user)
    assert len([entry for entry in entries if entry.reason == "daily"]) == 2


def test_export_writes_a_portable_folder(
    client: TestClient,
    tmp_path: Path,
) -> None:
    destination = tmp_path / "portable"
    created = client.post(
        "/v1/maintenance/backups/export",
        json={"destination": str(destination)},
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["path"] == str(destination.resolve())
    assert body["schema_version"] == 66
    assert (destination / "library.sqlite").is_file()
    media = destination / "library.media.sqlite"
    assert media.is_file()
    assert body["media_size_bytes"] == media.stat().st_size
    assert body["media_format"] == "current"
    assert (destination / "media-manifest.json").is_file()
    assert (destination / "media" / "media-index.csv").is_file()

    conflict = client.post(
        "/v1/maintenance/backups/export",
        json={"destination": str(destination)},
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "backup_conflict"

    overwritten = client.post(
        "/v1/maintenance/backups/export",
        json={"destination": str(destination), "overwrite": True},
    )
    assert overwritten.status_code == 201


def test_export_validation_rejects_bad_destinations(
    client: TestClient,
    tmp_path: Path,
) -> None:
    relative = client.post(
        "/v1/maintenance/backups/export",
        json={"destination": "my-library"},
    )
    assert relative.status_code == 422
    assert relative.json()["error"]["code"] == "invalid_backup_request"

    a_file = tmp_path / "not-a-folder"
    a_file.write_text("x", encoding="utf-8")
    wrong_type = client.post(
        "/v1/maintenance/backups/export",
        json={"destination": str(a_file)},
    )
    assert wrong_type.status_code == 422


def test_validate_backup_reports_library_fitness(
    client: TestClient,
    tmp_path: Path,
) -> None:
    created = client.post(
        "/v1/maintenance/backups",
        json={"reason": "manual"},
    ).json()

    valid = client.post(
        "/v1/maintenance/backups/validate",
        json={"path": created["path"]},
    )
    assert valid.status_code == 200
    assert valid.json()["valid"] is True
    assert valid.json()["schema_version"] == 66
    assert valid.json()["size_bytes"] > 0
    assert valid.json()["media_format"] == "current"
    assert valid.json()["is_folder"] is False
    assert valid.json()["library_id"] is not None

    junk = tmp_path / "junk.sqlite"
    junk.write_text("not a database", encoding="utf-8")
    invalid = client.post(
        "/v1/maintenance/backups/validate",
        json={"path": str(junk)},
    )
    assert invalid.status_code == 200
    assert invalid.json()["valid"] is False
    assert invalid.json()["error"]

    newer = tmp_path / "newer.sqlite"
    connection = sqlite3.connect(newer)
    try:
        connection.execute("CREATE TABLE library_meta (schema_version INTEGER)")
        connection.execute("INSERT INTO library_meta VALUES (99)")
        connection.commit()
    finally:
        connection.close()
    too_new = client.post(
        "/v1/maintenance/backups/validate",
        json={"path": str(newer)},
    )
    assert too_new.status_code == 200
    assert too_new.json()["valid"] is False
    assert "newer version" in too_new.json()["error"]


def test_validate_backup_refuses_the_open_library(
    client: TestClient,
    context: AppContext,
) -> None:
    assert context.library_file is not None
    response = client.post(
        "/v1/maintenance/backups/validate",
        json={"path": context.library_file},
    )
    assert response.status_code == 200
    assert response.json()["valid"] is False
    assert "open library" in response.json()["error"]


def test_unsupported_library_reports_gracefully(
    context: AppContext,
) -> None:
    unsupported = replace(context, backup_service=None)
    client = TestClient(create_app(unsupported), raise_server_exceptions=False)
    listing = client.get("/v1/maintenance/backups")
    assert listing.status_code == 200
    assert listing.json()["supported"] is False
    assert listing.json()["backups"] == []
    assert listing.json()["settings"] is None

    created = client.post(
        "/v1/maintenance/backups",
        json={"reason": "manual"},
    )
    assert created.status_code == 409
    assert created.json()["error"]["code"] == "backup_unsupported"

    for path, payload in (
        ("/v1/maintenance/backups/settings", {"directory": None, "auto_interval_minutes": 30, "recent_count": 10, "daily_count": 7, "weekly_count": 4, "monthly_count": 6}),
        ("/v1/maintenance/backups/export", {"destination": "x.sqlite"}),
        ("/v1/maintenance/backups/validate", {"path": "x.sqlite"}),
    ):
        method = client.put if path.endswith("settings") else client.post
        response = method(path, json=payload)
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "backup_unsupported"


def test_backup_api_requires_the_local_launch_token(database_url: str) -> None:
    context = create_app_context(
        database_url=database_url,
        environment="test",
        local_api_token="launch-token",
    )
    client = TestClient(create_app(context), raise_server_exceptions=False)
    try:
        assert client.get("/v1/maintenance/backups").status_code == 401
        headers = {"Authorization": "Bearer launch-token"}
        assert (
            client.get("/v1/maintenance/backups", headers=headers).status_code == 200
        )
        assert (
            client.get(
                "/v1/maintenance/backups/settings", headers=headers
            ).status_code
            == 200
        )
        assert (
            client.post(
                "/v1/maintenance/backups",
                json={"reason": "manual"},
                headers=headers,
            ).status_code
            == 201
        )
        assert (
            client.put(
                "/v1/maintenance/backups/settings",
                json={"directory": None, "auto_interval_minutes": 30, "recent_count": 10, "daily_count": 7, "weekly_count": 4, "monthly_count": 6},
                headers=headers,
            ).status_code
            == 200
        )
    finally:
        context.dispose()


def test_automatic_snapshot_is_listed(
    context: AppContext,
    client: TestClient,
) -> None:
    service = context.maintenance_service
    user = context.local_profile_id()
    entry = service.create(user, "auto")

    listing = client.get("/v1/maintenance/backups")

    assert listing.status_code == 200, listing.text
    assert any(
        item["name"] == entry.name and item["reason"] == "auto"
        for item in listing.json()["backups"]
    )
