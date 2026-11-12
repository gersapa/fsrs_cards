"""End-to-end import of .fszc containers for the UWorld note type."""

from __future__ import annotations

import hashlib
import io
import json
import zipfile
from typing import Any

from fastapi.testclient import TestClient

from tests.support import PNG_1X1


def _container(
    records: list[dict[str, Any]],
    media: list[tuple[str, bytes]] | None = None,
    *,
    note_type: str = "Uworld tests",
    record_count: int | None = None,
) -> bytes:
    media = media or []
    manifest: dict[str, Any] = {
        "format": "fsrs-cards-container",
        "format_version": 1,
        "note_type": note_type,
        "record_count": len(records) if record_count is None else record_count,
        "media": [
            {
                "path": path,
                "sha256": hashlib.sha256(data).hexdigest(),
                "byte_size": len(data),
                "mime_type": "image/png",
            }
            for path, data in media
        ],
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        for index, record in enumerate(records, start=1):
            archive.writestr(f"records/{index:04d}.json", json.dumps(record))
        for path, data in media:
            archive.writestr(path, data)
    return buffer.getvalue()


def _record(
    *,
    source_id: str = "uw-1",
    front: str = "Question stem",
    **overrides: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "source_id": source_id,
        "fields": {
            "front": front,
            "choice_1": "a) one",
            "choice_2": "b) two",
            "correct": "(b)",
            "explanation": "because",
        },
        "tags": ["uworld::cardio"],
    }
    payload.update(overrides)
    return payload


def _target_type(client: TestClient) -> str:
    created = client.post(
        "/v1/note-types",
        json={"name": "Uworld tests", "clone_from": "multiple_choice"},
    )
    assert created.status_code == 201, created.text
    return str(created.json()["key"])


def _options(client: TestClient, note_type_key: str) -> dict[str, Any]:
    deck = client.get("/v1/decks").json()[0]
    return {
        "note_type": note_type_key,
        "deck_id": deck["deck_id"],
        "existing_notes": "update",
        "match_scope": "notetype",
        "tag_all": [],
        "tag_updated": [],
        "default_priority": 3,
        "default_retention": None,
    }


def _inspect(client: TestClient, data: bytes):
    return client.post(
        "/v1/import/fszc/inspect",
        files={"file": ("set.fszc", data, "application/zip")},
    )


def _import(client: TestClient, data: bytes, options: dict[str, Any]):
    return client.post(
        "/v1/import/fszc",
        files={"file": ("set.fszc", data, "application/zip")},
        data={"options": json.dumps(options)},
    )


def test_inspect_and_import_adds_the_note_and_image(client: TestClient) -> None:
    note_type = _target_type(client)
    data = _container(
        [
            _record(
                front="Question ![stem](asset:media/stem.png)",
            )
        ],
        [("media/stem.png", PNG_1X1)],
    )

    inspected = _inspect(client, data)
    assert inspected.status_code == 200, inspected.text
    preview = inspected.json()
    assert preview["format"] == "fszc"
    assert preview["record_count"] == 1
    assert preview["media_count"] == 1
    assert preview["field_names"] == [
        "choice_1",
        "choice_2",
        "correct",
        "explanation",
        "front",
    ]
    match = next(
        item for item in preview["note_types"] if item["key"] == note_type
    )
    assert match["matches_hint"] is True
    assert preview["samples"][0]["fields"]["front"].startswith("Question")

    imported = _import(client, data, _options(client, note_type))
    assert imported.status_code == 200, imported.text
    report = imported.json()
    assert report["format"] == "fszc"
    assert report["added"] == 1
    assert report["counts"]["records"] == 1
    assert report["counts"]["media_imported"] == 1

    notes = client.get("/v1/notes").json()["items"]
    note = next(item for item in notes if item["note_type"] == note_type)
    assert note["guid"] == "uworld:uw-1"
    assert "media:" in note["fields"]["front"]
    assert "asset:" not in note["fields"]["front"]
    assert note["tags"] == ["uworld::cardio"]

    listing = client.get("/v1/media").json()
    assert listing["total"] == 1
    media_id = listing["items"][0]["media_id"]
    fetched = client.get(f"/v1/media/{media_id}/content")
    assert fetched.status_code == 200
    assert fetched.content == PNG_1X1


def test_reimport_is_idempotent_and_reuses_the_blob(client: TestClient) -> None:
    note_type = _target_type(client)
    first = _container(
        [_record(front="Question ![stem](asset:media/stem.png)")],
        [("media/stem.png", PNG_1X1)],
    )
    second = _container(
        [_record(source_id="uw-2", front="Other ![stem](asset:media/stem.png)")],
        [("media/stem.png", PNG_1X1)],
    )

    options = _options(client, note_type)
    assert _import(client, first, options).json()["added"] == 1
    again = _import(client, first, options).json()
    assert again["unchanged"] == 1
    assert again["added"] == 0
    assert again["counts"]["media_imported"] == 0
    assert again["counts"]["media_reused"] == 1

    other = _import(client, second, options).json()
    assert other["added"] == 1
    assert other["counts"]["media_imported"] == 0
    assert other["counts"]["media_reused"] == 1

    listing = client.get("/v1/media").json()
    assert listing["total"] == 1
    notes = client.get("/v1/notes").json()["items"]
    assert len([item for item in notes if item["note_type"] == note_type]) == 2


def test_bad_record_is_reported_without_blocking_good_records(
    client: TestClient,
) -> None:
    note_type = _target_type(client)
    data = _container(
        [
            _record(source_id="uw-1"),
            {
                "source_id": "uw-2",
                "fields": {"Question": "unknown field"},
            },
        ]
    )
    report = _import(client, data, _options(client, note_type)).json()
    assert report["added"] == 1
    assert report["skipped"] == 1
    assert report["errors"][0]["code"] == "invalid_note"
    assert report["errors"][0]["row"] == 2


def test_missing_asset_skips_the_record(client: TestClient) -> None:
    note_type = _target_type(client)
    data = _container(
        [
            _record(
                source_id="uw-1",
                front="Question ![x](asset:media/missing.png)",
            )
        ]
    )
    inspected = _inspect(client, data)
    assert inspected.status_code == 200
    assert inspected.json()["errors"][0]["code"] == "invalid_record"

    report = _import(client, data, _options(client, note_type)).json()
    assert report["added"] == 0
    assert report["skipped"] == 1
    assert report["errors"][0]["row"] == 1


def test_bad_checksum_skips_the_record_and_imports_nothing(
    client: TestClient,
) -> None:
    note_type = _target_type(client)
    data = _container(
        [_record(front="Question ![stem](asset:media/stem.png)")],
        [("media/stem.png", PNG_1X1)],
    )
    # Rewrite the manifest so the declared checksum no longer matches.
    source = io.BytesIO(data)
    buffer = io.BytesIO()
    with zipfile.ZipFile(source) as original, zipfile.ZipFile(
        buffer, "w"
    ) as target:
        for item in original.infolist():
            content = original.read(item)
            if item.filename == "manifest.json":
                manifest = json.loads(content)
                manifest["media"][0]["sha256"] = "0" * 64
                content = json.dumps(manifest).encode()
            target.writestr(item, content)
    report = _import(client, buffer.getvalue(), _options(client, note_type)).json()
    assert report["added"] == 0
    assert report["skipped"] == 1
    assert report["counts"]["media_invalid"] == 1
    assert report["errors"][0]["code"] == "invalid_asset"


def test_requires_a_multiple_choice_target(client: TestClient) -> None:
    data = _container([_record()])
    options = _options(client, "basic")
    response = _import(client, data, options)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "container_format_error"


def test_malformed_and_newer_containers_are_refused(client: TestClient) -> None:
    malformed = client.post(
        "/v1/import/fszc/inspect",
        files={"file": ("set.fszc", b"not a zip", "application/zip")},
    )
    assert malformed.status_code == 422
    assert malformed.json()["error"]["code"] == "container_format_error"

    data = _container([_record()])
    source = io.BytesIO(data)
    buffer = io.BytesIO()
    with zipfile.ZipFile(source) as original, zipfile.ZipFile(
        buffer, "w"
    ) as target:
        for item in original.infolist():
            content = original.read(item)
            if item.filename == "manifest.json":
                manifest = json.loads(content)
                manifest["format_version"] = 2
                content = json.dumps(manifest).encode()
            target.writestr(item, content)
    newer = client.post(
        "/v1/import/fszc/inspect",
        files={"file": ("set.fszc", buffer.getvalue(), "application/zip")},
    )
    assert newer.status_code == 422
    assert newer.json()["error"]["code"] == "unsupported_container_version"
