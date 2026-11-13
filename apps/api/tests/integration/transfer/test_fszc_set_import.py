"""Import a split .fszc set through the existing per-container endpoint."""

from __future__ import annotations

import hashlib
import json
import zipfile
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from tests.support import PNG_1X1, load_splitter

split = load_splitter()


def _record(source_id: str, front: str) -> dict[str, Any]:
    return {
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


def _source(
    path: Path,
    records: list[dict[str, Any]],
    media: dict[str, bytes],
) -> Path:
    manifest = {
        "format": "fsrs-cards-container",
        "format_version": 1,
        "note_type": "Uworld tests",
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
        for index, record in enumerate(records, start=1):
            archive.writestr(f"records/{index:04d}.json", json.dumps(record))
        for media_path, data in media.items():
            archive.writestr(media_path, data)
    return path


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
