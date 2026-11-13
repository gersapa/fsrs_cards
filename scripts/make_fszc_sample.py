"""Build the sample .fszc container used by the E2E test and documentation.

The format is deliberately small and reproducible:

    uworld-sample.fszc
    ├── manifest.json
    ├── records/0001.json
    └── media/
        ├── stem.png
        └── explanation.png

The sample targets the 21-field “Uworld Qbank” note type, carries a long
nested tag, and omits its per-record source so the manifest source fills it.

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

DATE_TIME = (2026, 11, 13, 0, 0, 0)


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
        "note_type": "Uworld Qbank",
        "source": "UWorld Step 1",
        "created_at": "2026-11-13T00:00:00Z",
        "record_count": 1,
        "media": [
            {
                "path": "media/stem.png",
                "sha256": sha256,
                "byte_size": len(PNG_STEM),
                "mime_type": "image/png",
            },
            {
                "path": "media/explanation.png",
                "sha256": sha256,
                "byte_size": len(PNG_STEM),
                "mime_type": "image/png",
            },
        ],
        "generator": "make_fszc_sample.py",
    }
    record = {
        "source_id": "12345",
        "fields": {
            "front": "Which enzyme is deficient in von Gierke disease?",
            "stem_media": "![stem](asset:media/stem.png)",
            "choice_1": "a) Hexokinase",
            "choice_2": "b) Glucose-6-phosphatase",
            "choice_3": "c) Pyruvate kinase",
            "correct": "(b)",
            "explanation": "Von Gierke disease lacks glucose-6-phosphatase.",
            "explanation_media": "![explanation](asset:media/explanation.png)",
            "question_id": "12345",
        },
        "tags": [
            "uworld::step1::biochemistry::metabolism::"
            "glycogen-storage-diseases::von-gierke"
        ],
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
        _write(archive, "media/explanation.png", PNG_STEM, stored=True)
    print(f"wrote {destination}")


if __name__ == "__main__":
    build(FIXTURE)
