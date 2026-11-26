"""End-to-end import of .fszc containers for the UWorld note type."""

from __future__ import annotations

import hashlib
import io
import json
import uuid
import zipfile
from typing import Any

from fastapi.testclient import TestClient

from tests.support import PNG_1X1

_GUID_NAMESPACE = uuid.UUID("0193a7c2-7d4e-7b21-9a10-4f8c2d6e1b33")

_NOTE_TYPE_DOC = {
    "format": "fsrs-cards-note-type",
    "format_version": 1,
    "note_type": {
        "name": "Uworld tests",
        "schema_version": 1,
        "fields": [
            {"name": "front", "required": True, "ordinal": 0},
            {"name": "choice_1", "required": True, "ordinal": 1},
            {"name": "choice_2", "required": True, "ordinal": 2},
            {"name": "correct", "required": True, "ordinal": 3},
            {"name": "explanation", "required": False, "ordinal": 4},
            {"name": "question_id", "required": True, "ordinal": 5},
        ],
        "templates": [
            {
                "key": "multiple_choice",
                "name": "Multiple Choice",
                "ordinal": 0,
                "render": {
                    "kind": "multiple_choice",
                    "question": "{{front}}",
                    "answer": "{{choice_1}}",
                    "choice_fields": ["choice_1", "choice_2"],
                    "correct_field": "correct",
                },
            }
        ],
    },
}


def _record_guid(name: str) -> str:
    return str(uuid.uuid5(_GUID_NAMESPACE, name))


def _container(
    records: list[dict[str, Any]],
    media: list[tuple[str, bytes]] | None = None,
    *,
    record_count: int | None = None,
) -> bytes:
    media = media or []
    manifest: dict[str, Any] = {
        "format": "fsrs-cards-container",
        "format_version": 3,
        "qbank_id": "uworld_step1",
        "year": "2026",
        "note_type": "note_type.json",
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
        archive.writestr("note_type.json", json.dumps(_NOTE_TYPE_DOC))
        for index, record in enumerate(records, start=1):
            archive.writestr(f"records/{index:04d}.json", json.dumps(record))
        for path, data in media:
            archive.writestr(path, data)
    return buffer.getvalue()


def _record(
    *,
    guid: str = "uw-1",
    front: str = "Question stem",
    **overrides: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "guid": _record_guid(guid),
        "fields": {
            "front": front,
            "choice_1": "a) one",
            "choice_2": "b) two",
            "correct": "(b)",
            "explanation": "because",
            "question_id": guid,
        },
        "tags": ["uworld::cardio"],
    }
    payload.update(overrides)
    return payload


def _target_type(client: TestClient) -> None:
    # The embedded note type is authoritative; no local type is needed.
    return None


def _options(client: TestClient, note_type_key: str | None) -> dict[str, Any]:
    deck = client.get("/v1/decks").json()[0]
    options: dict[str, Any] = {
        "deck_id": deck["deck_id"],
        "existing_notes": "update",
        "match_scope": "notetype",
        "tag_all": [],
        "tag_updated": [],
        "default_importance": "c",
        "default_retention": None,
    }
    if note_type_key:
        options["note_type"] = note_type_key
    return options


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
    assert preview["qbank_id"] == "uworld_step1"
    assert preview["year"] == "2026"
    assert preview["note_type_name"] == "Uworld tests"
    assert preview["field_names"] == [
        "front",
        "choice_1",
        "choice_2",
        "correct",
        "explanation",
        "question_id",
    ]
    assert preview["samples"][0]["fields"]["front"].startswith("Question")

    imported = _import(client, data, _options(client, None))
    assert imported.status_code == 200, imported.text
    report = imported.json()
    assert report["format"] == "fszc"
    assert report["added"] == 1
    assert report["counts"]["records"] == 1
    assert report["counts"]["media_imported"] == 1

    notes = client.get("/v1/notes").json()["items"]
    note = next(item for item in notes if item["guid"])
    assert note["guid"] == _record_guid("uw-1")
    assert "media:" in note["fields"]["front"]
    assert "asset:" not in note["fields"]["front"]
    assert set(note["tags"]) >= {"uworld::cardio", "qbank::uworld_step1", "year::2026"}

    listing = client.get("/v1/media").json()
    assert listing["total"] == 1
    media_id = listing["items"][0]["media_id"]
    fetched = client.get(f"/v1/media/{media_id}/content")
    assert fetched.status_code == 200
    assert fetched.content == PNG_1X1


def test_reimport_is_idempotent_and_reuses_the_blob(client: TestClient) -> None:
    first = _container(
        [_record(front="Question ![stem](asset:media/stem.png)")],
        [("media/stem.png", PNG_1X1)],
    )
    second = _container(
        [_record(guid="uw-2", front="Other ![stem](asset:media/stem.png)")],
        [("media/stem.png", PNG_1X1)],
    )

    options = _options(client, None)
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
    assert len(notes) == 2


def test_import_reuses_a_definition_compatible_note_type(
    client: TestClient,
) -> None:
    # A .fsznt import stores the same definition under "(imported)" because
    # the original name was taken. A container that still carries the
    # original name must reuse that type, not create another copy.
    imported_document = json.loads(json.dumps(_NOTE_TYPE_DOC))
    imported_document["note_type"]["name"] = "Uworld tests (imported)"
    created = client.post(
        "/v1/import/note-type",
        json={"content": json.dumps(imported_document)},
    )
    assert created.status_code == 201, created.text
    imported_type = created.json()
    before = {
        item["note_type_id"] for item in client.get("/v1/note-types").json()
    }

    report = _import(client, _container([_record()]), _options(client, None))
    assert report.status_code == 200, report.text
    assert report.json()["added"] == 1

    after = {
        item["note_type_id"] for item in client.get("/v1/note-types").json()
    }
    assert after == before

    note = next(
        item
        for item in client.get("/v1/notes").json()["items"]
        if item["guid"] == _record_guid("uw-1")
    )
    assert note["note_type"] == imported_type["key"]


def test_bad_record_is_reported_without_blocking_good_records(
    client: TestClient,
) -> None:
    data = _container(
        [
            _record(guid="uw-1"),
            {
                "guid": _record_guid("uw-2"),
                "fields": {
                    "front": "Question",
                    "question_id": "uw-2",
                    "Question": "unknown field",
                },
            },
        ]
    )
    report = _import(client, data, _options(client, None)).json()
    assert report["added"] == 1
    assert report["skipped"] == 1
    assert report["errors"][0]["code"] == "invalid_note"
    assert report["errors"][0]["row"] == 2


def test_missing_asset_skips_the_record(client: TestClient) -> None:
    data = _container(
        [
            _record(
                guid="uw-1",
                front="Question ![x](asset:media/missing.png)",
            )
        ]
    )
    inspected = _inspect(client, data)
    assert inspected.status_code == 200
    assert inspected.json()["errors"][0]["code"] == "invalid_record"

    report = _import(client, data, _options(client, None)).json()
    assert report["added"] == 0
    assert report["skipped"] == 1
    assert report["errors"][0]["row"] == 1


def test_bad_checksum_skips_the_record_and_imports_nothing(
    client: TestClient,
) -> None:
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
    report = _import(client, buffer.getvalue(), _options(client, None)).json()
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
                manifest["format_version"] = 4
                content = json.dumps(manifest).encode()
            target.writestr(item, content)
    newer = client.post(
        "/v1/import/fszc/inspect",
        files={"file": ("set.fszc", buffer.getvalue(), "application/zip")},
    )
    assert newer.status_code == 422
    assert newer.json()["error"]["code"] == "unsupported_container_version"
