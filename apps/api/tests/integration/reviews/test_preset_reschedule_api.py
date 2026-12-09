"""Preset reschedule API surface (DO-5)."""

from __future__ import annotations

from uuid import UUID

from fastapi.testclient import TestClient

from fsrs_cards_api.modules.content.service import ContentService

PROGRESS_ID = "01234567-abcd-4abc-8abc-0123456789ab"


def _set_switch(
    content: ContentService,
    user: object,
    preset_id: UUID,
    *,
    enabled: bool,
) -> None:
    options = content.get_preset_options(user, preset_id)  # type: ignore[arg-type]
    content.update_preset_options(
        user,  # type: ignore[arg-type]
        preset_id,
        expected_version=options.version,
        reschedule_on_change=enabled,
    )


def test_preview_reports_switch_version_and_counts(
    client: TestClient,
    content: ContentService,
    user: object,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]

    response = client.get(f"/v1/presets/{preset.id}/reschedule/preview")

    assert response.status_code == 200
    body = response.json()
    assert body["preset_id"] == str(preset.id)
    assert body["reschedule_on_change"] is False
    assert isinstance(body["preset_version"], int)
    assert body["counts"]["review_scope"] == 0
    assert body["counts"]["total"] == 0


def test_start_is_rejected_when_the_switch_is_off(
    client: TestClient,
    content: ContentService,
    user: object,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]

    response = client.post(
        f"/v1/presets/{preset.id}/reschedule",
        json={
            "progress_id": PROGRESS_ID,
            "expected_preset_version": preset.version,
        },
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "reschedule_disabled"


def test_start_rejects_a_stale_preset_version(
    client: TestClient,
    content: ContentService,
    user: object,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    _set_switch(content, user, preset.id, enabled=True)
    stale_version = preset.version
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        desired_retention=0.79,
    )

    response = client.post(
        f"/v1/presets/{preset.id}/reschedule",
        json={
            "progress_id": PROGRESS_ID,
            "expected_preset_version": stale_version,
        },
    )

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "reschedule_conflict"


def test_start_with_an_empty_scope_completes(
    client: TestClient,
    content: ContentService,
    user: object,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    _set_switch(content, user, preset.id, enabled=True)
    preview = client.get(
        f"/v1/presets/{preset.id}/reschedule/preview"
    ).json()

    response = client.post(
        f"/v1/presets/{preset.id}/reschedule",
        json={
            "progress_id": PROGRESS_ID,
            "expected_preset_version": preview["preset_version"],
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "completed"
    assert body["eligible"] == 0
    assert body["processed"] == 0

    progress = client.get(
        f"/v1/presets/{preset.id}/reschedule/progress/{PROGRESS_ID}"
    )
    assert progress.status_code == 200
    assert progress.json()["phase"] == "done"
    assert progress.json()["done"] is True


def test_unknown_progress_is_404(client: TestClient, content: ContentService, user: object) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]

    response = client.get(
        f"/v1/presets/{preset.id}/reschedule/progress/{PROGRESS_ID}"
    )

    assert response.status_code == 404


def test_invalid_progress_id_is_rejected_by_validation(
    client: TestClient,
    content: ContentService,
    user: object,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    _set_switch(content, user, preset.id, enabled=True)

    response = client.post(
        f"/v1/presets/{preset.id}/reschedule",
        json={
            "progress_id": "short",
            "expected_preset_version": preset.version,
        },
    )

    assert response.status_code == 422
