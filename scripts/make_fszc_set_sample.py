"""Build the committed multi-volume `.fszc` set used by the E2E tests.

The source has three records and two images; one image is used by two records.
A 64 KiB part size forces three volumes, so the set exercises cross-volume
shared media (the image is repeated per volume and deduplicated on import).

Run from the repository root:

    python scripts/make_fszc_set_sample.py
"""

from __future__ import annotations

import base64
import hashlib
import json
import tempfile
import uuid
import zipfile
from pathlib import Path

import split_fszc

ROOT = Path(__file__).resolve().parent.parent
FIXTURE_DIR = ROOT / "apps" / "workbench" / "e2e" / "fixtures" / "uworld-sample-set"
PART_SIZE = 64 * 1024
DATE_TIME = (2026, 11, 12, 0, 0, 0)
PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="
)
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
            {"name": "choice_3", "required": False, "ordinal": 3},
            {"name": "correct", "required": True, "ordinal": 4},
            {"name": "explanation", "required": False, "ordinal": 5},
            {"name": "question_id", "required": True, "ordinal": 6},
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
                    "choice_fields": ["choice_1", "choice_2", "choice_3"],
                    "correct_field": "correct",
                },
            }
        ],
    },
}


def _media(tag: str) -> bytes:
    marker = tag.encode("utf-8")
    return PNG_1X1 + marker + b"\x00" * (40_000 - len(PNG_1X1) - len(marker))


def _record(source_id: str, front: str) -> dict[str, object]:
    return {
        "guid": str(uuid.uuid5(_GUID_NAMESPACE, source_id)),
        "fields": {
            "front": front,
            "choice_1": "a) Hexokinase",
            "choice_2": "b) Glucose-6-phosphatase",
            "choice_3": "c) Pyruvate kinase",
            "correct": "(b)",
            "explanation": "Von Gierke disease lacks glucose-6-phosphatase.",
            "question_id": source_id,
        },
        "tags": ["uworld::biochemistry"],
    }


def build(
    source: Path,
    media: dict[str, bytes],
    records: list[dict[str, object]],
) -> None:
    manifest = {
        "format": "fsrs-cards-container",
        "format_version": 2,
        "qbank_id": "uworld_step1",
        "year": "2026",
        "note_type": "note_type.json",
        "created_at": "2026-11-12T00:00:00Z",
        "record_count": len(records),
        "media": [
            {
                "path": path,
                "sha256": hashlib.sha256(data).hexdigest(),
                "byte_size": len(data),
                "mime_type": "image/png",
            }
            for path, data in media.items()
        ],
        "generator": "make_fszc_set_sample.py",
    }
    with zipfile.ZipFile(source, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest, indent=2, sort_keys=True))
        archive.writestr("note_type.json", json.dumps(_NOTE_TYPE_DOC, indent=2, sort_keys=True))
        for index, record in enumerate(records, start=1):
            archive.writestr(
                f"records/{index:04d}.json",
                json.dumps(record, indent=2, sort_keys=True),
            )
        for media_path, data in media.items():
            archive.writestr(media_path, data)


def main() -> None:
    FIXTURE_DIR.mkdir(parents=True, exist_ok=True)
    media = {
        "media/shared.png": _media("shared"),
        "media/other.png": _media("other"),
    }
    records = [
        _record("set-1", "Shared image one ![shared](asset:media/shared.png)"),
        _record("set-2", "Other image ![other](asset:media/other.png)"),
        _record("set-3", "Shared image two ![shared](asset:media/shared.png)"),
    ]
    with tempfile.TemporaryDirectory() as temporary:
        source = Path(temporary) / "uworld-sample-set.fszc"
        build(source, media, records)
        result = split_fszc.split(
            source,
            part_size=PART_SIZE,
            output_dir=FIXTURE_DIR,
            force=True,
        )
    assert len(result.parts) == 3, len(result.parts)
    for part in result.parts:
        print(f"wrote {part.path} ({part.size:,} bytes)")
    print("wrote parts")


if __name__ == "__main__":
    main()
