"""Build the sample .fszc container used by the E2E test and documentation.

The format is deliberately small and reproducible:

    uworld-sample.fszc
    ├── manifest.json
    ├── records/0001.json
    └── media/stem.png

Run from the repository root:

    uv run python scripts/make_fszc_sample.py
"""

from __future__ import annotations

import base64
import hashlib
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "apps" / "workbench" / "e2e" / "fixtures" / "uworld-sample.fszc"

# Deliberately different bytes from the E2E PNG_1X1 fixture: the media specs
# already upload that image, and the .fszc test asserts a newly added asset.
PNG_STEM = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mO4tJYBAAPUAYA1CLRRAAAAAElFTkSuQmCC"
)

DATE_TIME = (2026, 11, 12, 0, 0, 0)


def _write(archive: zipfile.ZipFile, name: str, data: bytes, *, stored: bool) -> None:
    info = zipfile.ZipInfo(name, date_time=DATE_TIME)
    info.compress_type = zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED
    info.external_attr = 0o644 << 16
    archive.writestr(info, data)


def build(destination: Path) -> None:
    sha256 = hashlib.sha256(PNG_STEM).hexdigest()
    manifest = {
        "format": "fsrs-cards-container",
        "format_version": 1,
        "note_type": "Uworld tests",
        "created_at": "2026-11-12T00:00:00Z",
        "record_count": 1,
        "media": [
            {
                "path": "media/stem.png",
                "sha256": sha256,
                "byte_size": len(PNG_STEM),
                "mime_type": "image/png",
            }
        ],
        "generator": "make_fszc_sample.py",
    }
    record = {
        "source_id": "uw-1",
        "fields": {
            "front": "Which enzyme is deficient? ![stem](asset:media/stem.png)",
            "choice_1": "a) Hexokinase",
            "choice_2": "b) Glucose-6-phosphatase",
            "choice_3": "c) Pyruvate kinase",
            "correct": "(b)",
            "explanation": "Von Gierke disease lacks glucose-6-phosphatase.",
        },
        "tags": ["uworld::biochemistry"],
    }
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destination, "w") as archive:
        _write(
            archive,
            "manifest.json",
            json.dumps(manifest, indent=2, sort_keys=True).encode("utf-8"),
            stored=False,
        )
        _write(
            archive,
            "records/0001.json",
            json.dumps(record, indent=2, sort_keys=True).encode("utf-8"),
            stored=False,
        )
        _write(archive, "media/stem.png", PNG_STEM, stored=True)
    print(f"wrote {destination}")


if __name__ == "__main__":
    build(FIXTURE)
