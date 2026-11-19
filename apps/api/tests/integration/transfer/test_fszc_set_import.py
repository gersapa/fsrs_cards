"""Import a split .fszc set through the existing per-container endpoint."""

from __future__ import annotations

import hashlib
import json
import uuid
import zipfile
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from tests.support import PNG_1X1, load_splitter

split = load_splitter()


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


def _record(source_id: str, front: str) -> dict[str, Any]:
    return {
        "guid": str(uuid.uuid5(_GUID_NAMESPACE, source_id)),
        "fields": {
            "front": front,
            "choice_1": "a) one",
            "choice_2": "b) two",
            "correct": "(b)",
            "explanation": "because",
            "question_id": source_id,
        },
        "tags": ["uworld::cardio"],
    }


def _source(
    path: Path,
    records: list[dict[str, Any]],
    media: dict[str, bytes],
) -> Path:
    manifest = {
        "format": "fsrs-cards-container",
        "format_version": 2,
        "qbank_id": "uworld_step1",
        "year": "2026",
        "note_type": "note_type.json",
        "record_count": len(records),
        "media": [
            {
                "path": media_path,
                "sha256": hashlib.sha256(data).hexdigest(),
                "byte_size": len(data),
                "mime_type": "image/png",
            }
            for media_path, data in media.items()
        ],
    }
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("note_type.json", json.dumps(_NOTE_TYPE_DOC))
        for index, record in enumerate(records, start=1):
            archive.writestr(f"records/{index:04d}.json", json.dumps(record))
        for media_path, data in media.items():
            archive.writestr(media_path, data)
    return path


def _target_type(client: TestClient) -> None:
    return None


def _options(client: TestClient, note_type_key: str | None) -> dict[str, Any]:
    deck = client.get("/v1/decks").json()[0]
    options: dict[str, Any] = {
        "deck_id": deck["deck_id"],
        "existing_notes": "update",
        "match_scope": "notetype",
        "tag_all": [],
        "tag_updated": [],
        "default_priority": 3,
        "default_retention": None,
    }
    if note_type_key:
        options["note_type"] = note_type_key
    return options


def _inspect(client: TestClient, path: Path):
    return client.post(
        "/v1/import/fszc/inspect",
        files={"file": (path.name, path.read_bytes(), "application/zip")},
    )


def _import(client: TestClient, path: Path, options: dict[str, Any]):
    return client.post(
        "/v1/import/fszc",
        files={"file": (path.name, path.read_bytes(), "application/zip")},
        data={"options": json.dumps(options)},
    )


def test_split_set_imports_every_part_and_dedupes_shared_media(
    client: TestClient,
    tmp_path: Path,
) -> None:
    note_type = _target_type(client)
    options = _options(client, note_type)
    media = {
        "media/a.png": PNG_1X1 + b"A" * 40_000,
        "media/b.png": PNG_1X1 + b"B" * 40_000,
    }
    records = [
        _record("set-1", "One ![a](asset:media/a.png)"),
        _record("set-2", "Two ![b](asset:media/b.png)"),
        _record("set-3", "Three ![a](asset:media/a.png)"),
    ]
    source = _source(tmp_path / "uworld.fszc", records, media)
    result = split.split(
        source,
        part_size=64 * 1024,
        output_dir=tmp_path / "set",
        force=True,
    )
    assert len(result.parts) == 3
    parts = sorted((tmp_path / "set").glob("fs*.fszc"))
    reports = []
    for part in parts:
        inspected = _inspect(client, part)
        assert inspected.status_code == 200, inspected.text
        assert inspected.json()["record_count"] == 1
        report = _import(client, part, options)
        assert report.status_code == 200, report.text
        reports.append(report.json())

    assert sum(report["added"] for report in reports) == 3
    assert sum(report["counts"]["media_imported"] for report in reports) == 2
    assert sum(report["counts"]["media_reused"] for report in reports) == 1

    again = [_import(client, part, options).json() for part in parts]
    assert all(report["added"] == 0 for report in again)
    assert sum(report["counts"]["media_reused"] for report in again) == 3
