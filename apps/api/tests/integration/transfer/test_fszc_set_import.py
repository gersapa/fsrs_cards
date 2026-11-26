"""Staged split-set import: begin, parts, commit, and atomicity."""

from __future__ import annotations

import hashlib
import json
import zipfile
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from tests.support import PNG_1X1, load_splitter

split = load_splitter()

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
    import uuid

    return {
        "guid": str(
            uuid.uuid5(
                uuid.UUID("0193a7c2-7d4e-7b21-9a10-4f8c2d6e1b33"),
                source_id,
            )
        ),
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
        "format_version": 3,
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


def _options(client: TestClient) -> dict[str, Any]:
    deck = client.get("/v1/decks").json()[0]
    return {
        "deck_id": deck["deck_id"],
        "existing_notes": "update",
        "match_scope": "notetype",
        "tag_all": [],
        "tag_updated": [],
        "default_importance": "c",
        "default_retention": None,
    }


def _build_set(tmp_path: Path) -> Path:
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
    return tmp_path / "set"


def _upload(client: TestClient, set_id: str, path: Path):
    return client.post(
        f"/v1/import/set/{set_id}/parts",
        files={"file": (path.name, path.read_bytes(), "application/zip")},
    )


def test_split_set_imports_atomically_and_dedupes_media(
    client: TestClient,
    tmp_path: Path,
) -> None:
    output = _build_set(tmp_path)
    parts = sorted(output.glob("*.part*.fszc"))

    begun = client.post(
        "/v1/import/set/begin",
        files={
            "file": (
                parts[0].name,
                parts[0].read_bytes(),
                "application/zip",
            )
        },
    )
    assert begun.status_code == 200, begun.text
    body = begun.json()
    set_id = body["set_id"]
    assert body["format"] == "fszc"
    assert body["part_count"] == 3
    assert [entry["name"] for entry in body["parts"]] == [
        part.name for part in parts
    ]

    for part in parts[1:]:
        staged = _upload(client, set_id, part)
        assert staged.status_code == 200, staged.text
        assert staged.json()["set_id"] == set_id
    state = client.get(f"/v1/import/set/{set_id}").json()
    assert state["complete"] is True
    assert state["missing"] == []

    committed = client.post(
        f"/v1/import/set/{set_id}/commit",
        data={"options": json.dumps(_options(client))},
    )
    assert committed.status_code == 200, committed.text
    report = committed.json()
    assert report["format"] == "fszc"
    assert report["added"] == 3
    assert report["counts"]["media_imported"] == 2

    notes = client.get("/v1/notes").json()["items"]
    assert len(notes) == 3
    listing = client.get("/v1/media").json()
    assert listing["total"] == 2

    # The set is consumed after commit.
    assert client.get(f"/v1/import/set/{set_id}").status_code == 422


def test_a_mismatched_part_blocks_the_whole_set(
    client: TestClient,
    tmp_path: Path,
) -> None:
    output = _build_set(tmp_path)
    parts = sorted(output.glob("*.part*.fszc"))
    begun = client.post(
        "/v1/import/set/begin",
        files={
            "file": (
                parts[0].name,
                parts[0].read_bytes(),
                "application/zip",
            )
        },
    ).json()
    set_id = begun["set_id"]

    # A same-named part with different bytes fails its SHA-256.
    tampered = parts[1].read_bytes() + b"x"
    response = client.post(
        f"/v1/import/set/{set_id}/parts",
        files={"file": (parts[1].name, tampered, "application/zip")},
    )
    assert response.status_code == 422
    assert client.get("/v1/notes").json()["items"] == []

    # The staging folder can be discarded.
    deleted = client.delete(f"/v1/import/set/{set_id}")
    assert deleted.status_code == 204
    assert client.get(f"/v1/import/set/{set_id}").status_code == 422
