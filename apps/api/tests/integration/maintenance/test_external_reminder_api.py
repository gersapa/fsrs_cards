"""External backup reminder API, persistence, and export-reset rules."""

from __future__ import annotations

import sqlite3
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext

NOW = "2026-11-11 00:00:00.000000"


def _age_tracking(
    context: AppContext,
    days: int,
    *,
    age_last_export: bool = False,
) -> None:
    started = (datetime.now(UTC) - timedelta(days=days)).strftime(
        "%Y-%m-%d %H:%M:%S.%f"
    )
    with sqlite3.connect(context.library_file or "") as connection:
        if age_last_export:
            connection.execute(
                "update backup_settings set external_reminder_started_at = ?, "
                "external_last_export_at = ?",
                (started, started),
            )
        else:
            connection.execute(
                "update backup_settings set external_reminder_started_at = ?",
                (started,),
            )


def _reminder(client: TestClient) -> dict[str, object]:
    response = client.get("/v1/maintenance/backups/reminder")
    assert response.status_code == 200, response.text
    return response.json()


def test_reminder_defaults(client: TestClient) -> None:
    body = _reminder(client)
    assert body["supported"] is True
    assert body["settings"] == {
        "enabled": True,
        "amount": 1,
        "unit": "weeks",
        "default_directory": None,
        "default_directory_available": True,
    }
    status = body["status"]
    assert status["started_at"] is not None
    assert status["last_external_export_at"] is None
    assert status["snoozed_until"] is None
    assert status["is_due"] is False
    assert status["snooze_days"] == 1
    started = datetime.fromisoformat(status["started_at"])
    due = datetime.fromisoformat(status["next_due_at"])
    assert due - started == timedelta(days=7)


def test_reminder_patch_merges_and_preserves_state(
    client: TestClient,
    context: AppContext,
    tmp_path: Path,
) -> None:
    first = _reminder(client)
    started_at = first["status"]["started_at"]

    updated = client.patch(
        "/v1/maintenance/backups/reminder",
        json={"amount": 10, "unit": "days"},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["settings"]["amount"] == 10
    assert updated.json()["settings"]["unit"] == "days"
    assert updated.json()["status"]["started_at"] == started_at

    disabled = client.patch(
        "/v1/maintenance/backups/reminder",
        json={"enabled": False},
    )
    assert disabled.status_code == 200, disabled.text
    assert disabled.json()["settings"]["enabled"] is False
    assert disabled.json()["settings"]["amount"] == 10
    assert disabled.json()["settings"]["unit"] == "days"

    destination = tmp_path / "external"
    destination.mkdir()
    with_folder = client.patch(
        "/v1/maintenance/backups/reminder",
        json={"default_directory": str(destination)},
    )
    assert with_folder.status_code == 200, with_folder.text
    assert with_folder.json()["settings"]["default_directory"] == str(
        destination.resolve()
    )
    assert with_folder.json()["settings"]["default_directory_available"] is True

    preserved = client.patch(
        "/v1/maintenance/backups/reminder",
        json={"enabled": True},
    ).json()
    assert preserved["settings"]["amount"] == 10
    assert preserved["settings"]["unit"] == "days"
    assert preserved["settings"]["default_directory"] == str(
        destination.resolve()
    )
    assert preserved["status"]["started_at"] == started_at

    cleared = client.patch(
        "/v1/maintenance/backups/reminder",
        json={"default_directory": None},
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["settings"]["default_directory"] is None


def test_reminder_validation(client: TestClient, tmp_path: Path) -> None:
    cases = [
        {"amount": 0, "unit": "days"},
        {"amount": 31, "unit": "days"},
        {"amount": 0, "unit": "weeks"},
        {"amount": 5, "unit": "weeks"},
        {"amount": 0, "unit": "months"},
        {"amount": 13, "unit": "months"},
        {"unit": "years"},
        {"default_directory": "relative/folder"},
        {"last_external_export_at": NOW},
    ]
    for payload in cases:
        response = client.patch(
            "/v1/maintenance/backups/reminder",
            json=payload,
        )
        assert response.status_code == 422, (payload, response.text)

    empty = client.patch("/v1/maintenance/backups/reminder", json={})
    assert empty.status_code == 422

    file_path = tmp_path / "not-a-folder"
    file_path.write_text("x", encoding="utf-8")
    not_folder = client.patch(
        "/v1/maintenance/backups/reminder",
        json={"default_directory": str(file_path)},
    )
    assert not_folder.status_code == 422


def test_missing_default_directory_is_a_valid_saved_path(
    client: TestClient,
    tmp_path: Path,
) -> None:
    missing = tmp_path / "disconnected"
    response = client.patch(
        "/v1/maintenance/backups/reminder",
        json={"default_directory": str(missing)},
    )
    assert response.status_code == 200, response.text
    assert response.json()["settings"]["default_directory_available"] is False

    missing.mkdir()
    available = _reminder(client)
    assert available["settings"]["default_directory_available"] is True


def test_export_resets_and_internal_snapshot_does_not(
    client: TestClient,
    context: AppContext,
    tmp_path: Path,
) -> None:
    _reminder(client)
    _age_tracking(context, 8)
    assert _reminder(client)["status"]["is_due"] is True

    snapshot = client.post(
        "/v1/maintenance/backups",
        json={"reason": "manual"},
    )
    assert snapshot.status_code == 201, snapshot.text
    still_due = _reminder(client)
    assert still_due["status"]["is_due"] is True
    assert still_due["status"]["last_external_export_at"] is None

    failed_destination = tmp_path / "non-empty"
    failed_destination.mkdir()
    (failed_destination / "junk.txt").write_text("x", encoding="utf-8")
    failed = client.post(
        "/v1/maintenance/backups/export",
        json={"destination": str(failed_destination)},
    )
    assert failed.status_code == 409
    assert _reminder(client)["status"]["last_external_export_at"] is None

    copy = tmp_path / "copy"
    exported = client.post(
        "/v1/maintenance/backups/export",
        json={"destination": str(copy)},
    )
    assert exported.status_code == 201, exported.text
    after = _reminder(client)
    assert after["status"]["last_external_export_at"] is not None
    assert after["status"]["is_due"] is False
    assert after["status"]["next_due_at"] is not None

    # The profile-deletion archive path bypasses the reminder recorder.
    _age_tracking(context, 8, age_last_export=True)
    assert _reminder(client)["status"]["is_due"] is True
    context.maintenance_service.export(
        str(tmp_path / "profile-archive"), overwrite=False
    )
    assert _reminder(client)["status"]["is_due"] is True


def test_dated_export_creates_a_new_folder_and_records(
    client: TestClient,
    tmp_path: Path,
) -> None:
    parent = tmp_path / "external"
    parent.mkdir()
    configured = client.patch(
        "/v1/maintenance/backups/reminder",
        json={"default_directory": str(parent)},
    )
    assert configured.status_code == 200, configured.text

    exported = client.post(
        "/v1/maintenance/backups/export",
        json={"destination": str(parent), "mode": "dated"},
    )
    assert exported.status_code == 201, exported.text
    entry = exported.json()
    assert Path(entry["path"]).parent == parent.resolve()
    assert Path(entry["path"]).name.startswith("library-")
    assert Path(entry["path"]).name.endswith("-manual")
    assert Path(entry["path"]).is_dir()
    assert _reminder(client)["status"]["last_external_export_at"] is not None

    second = client.post(
        "/v1/maintenance/backups/export",
        json={"destination": str(parent), "mode": "dated"},
    )
    assert second.status_code == 201, second.text
    assert second.json()["path"] != entry["path"]


def test_snooze_uses_the_interval_and_caps_at_thirty_days(
    client: TestClient,
    context: AppContext,
) -> None:
    client.patch(
        "/v1/maintenance/backups/reminder",
        json={"amount": 10, "unit": "days"},
    )
    _age_tracking(context, 11)
    assert _reminder(client)["status"]["is_due"] is True

    snoozed = client.post("/v1/maintenance/backups/reminder/snooze")
    assert snoozed.status_code == 200, snoozed.text
    status = snoozed.json()["status"]
    assert status["snooze_days"] == 2
    assert status["is_due"] is False
    assert status["next_due_at"] == status["snoozed_until"]

    client.patch(
        "/v1/maintenance/backups/reminder",
        json={"amount": 12, "unit": "months"},
    )
    _age_tracking(context, 366)
    capped = client.post("/v1/maintenance/backups/reminder/snooze")
    assert capped.status_code == 200, capped.text
    assert capped.json()["status"]["snooze_days"] == 30


def test_base_settings_save_does_not_touch_reminder_state(
    client: TestClient,
) -> None:
    client.patch(
        "/v1/maintenance/backups/reminder",
        json={"enabled": False, "amount": 3, "unit": "weeks"},
    )
    before = _reminder(client)

    saved = client.put(
        "/v1/maintenance/backups/settings",
        json={
            "directory": None,
            "auto_interval_minutes": 45,
            "recent_count": 5,
            "daily_count": 8,
            "weekly_count": 3,
            "monthly_count": 2,
        },
    )
    assert saved.status_code == 200, saved.text
    after = _reminder(client)
    assert after == before


def test_reminder_is_per_user(
    client: TestClient,
    context: AppContext,
) -> None:
    _reminder(client)
    local_before = _reminder(client)
    other = uuid4()
    with sqlite3.connect(context.library_file or "") as connection:
        connection.execute(
            "insert into users (user_id, display_name, is_local, created_at, "
            "updated_at) values (?, 'Other', 0, ?, ?)",
            (other.hex, NOW, NOW),
        )

    context.maintenance_service.update_reminder(other, enabled=False)
    context.maintenance_service.record_external_export(other, datetime.now(UTC))
    local_after = _reminder(client)
    assert local_after == local_before


def test_unsupported_library_hides_reminders(context: AppContext) -> None:
    unsupported = replace(context, backup_service=None)
    client = TestClient(create_app(unsupported), raise_server_exceptions=False)
    status = client.get("/v1/maintenance/backups/reminder")
    assert status.status_code == 200
    assert status.json() == {
        "supported": False,
        "settings": None,
        "status": None,
    }

    response = client.patch(
        "/v1/maintenance/backups/reminder",
        json={"enabled": False},
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "backup_unsupported"

    snooze = client.post("/v1/maintenance/backups/reminder/snooze")
    assert snooze.status_code == 409
    assert snooze.json()["error"]["code"] == "backup_unsupported"
