"""Backup listing/creation API and local-mode auth."""

from __future__ import annotations

from dataclasses import replace

from fastapi.testclient import TestClient

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import AppContext, create_app_context


def test_backup_api_round_trip(client: TestClient) -> None:
    listing = client.get("/v1/maintenance/backups")
    assert listing.status_code == 200
    body = listing.json()
    assert body["supported"] is True
    assert body["library_path"].endswith("library.sqlite")
    assert body["backup_dir"].endswith("backups")
    assert body["backups"] == []

    created = client.post(
        "/v1/maintenance/backups",
        json={"reason": "manual"},
    )
    assert created.status_code == 201, created.text
    entry = created.json()
    assert entry["reason"] == "manual"
    assert entry["schema_version"] == 26
    assert entry["size_bytes"] > 0
    assert entry["name"].endswith(".sqlite")

    refreshed = client.get("/v1/maintenance/backups").json()
    assert [item["name"] for item in refreshed["backups"]] == [entry["name"]]


def test_invalid_reason_is_rejected(client: TestClient) -> None:
    response = client.post(
        "/v1/maintenance/backups",
        json={"reason": "daily"},
    )
    assert response.status_code == 422


def test_unsupported_library_reports_gracefully(
    context: AppContext,
) -> None:
    unsupported = replace(context, backup_service=None)
    client = TestClient(create_app(unsupported), raise_server_exceptions=False)
    listing = client.get("/v1/maintenance/backups")
    assert listing.status_code == 200
    assert listing.json()["supported"] is False
    assert listing.json()["backups"] == []

    created = client.post(
        "/v1/maintenance/backups",
        json={"reason": "manual"},
    )
    assert created.status_code == 409
    assert created.json()["error"]["code"] == "backup_unsupported"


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
            client.post(
                "/v1/maintenance/backups",
                json={"reason": "manual"},
                headers=headers,
            ).status_code
            == 201
        )
    finally:
        context.dispose()
