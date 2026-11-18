"""`.fsz` archive format guards and codec."""

from __future__ import annotations

import io
import json
import zipfile
from datetime import UTC, datetime
from uuid import uuid4

import pytest

from fsrs_cards_api.modules.import_export import archive as fmt
from fsrs_cards_api.modules.import_export.archive_import import load_archive
from fsrs_cards_api.modules.import_export.errors import ArchiveFormatError


def _manifest(**overrides: object) -> dict[str, object]:
    data: dict[str, object] = {
        "format": fmt.ARCHIVE_FORMAT,
        "format_version": 1,
        "schema_version": 44,
        "exported_at": "2026-11-17T10:00:00+00:00",
        "mode": "full",
        "media": {"included": False},
        "counts": {},
        "sections": [],
        "media_files": [],
    }
    data.update(overrides)
    return data


def test_manifest_round_trip_and_defaults() -> None:
    parsed = fmt.parse_manifest(_manifest(), supported_schema=44)
    assert parsed.mode == "full"
    assert parsed.media_included is False
    assert parsed.sections == ()


@pytest.mark.parametrize(
    "overrides",
    [
        {"format": "something-else"},
        {"format_version": 99},
        {"schema_version": 45},
        {"schema_version": 43},
        {"mode": "partial"},
        {"exported_at": ""},
    ],
)
def test_manifest_rejects_invalid_headers(overrides: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        fmt.parse_manifest(_manifest(**overrides), supported_schema=44)


def test_manifest_rejects_unknown_sections() -> None:
    with pytest.raises(ValueError):
        fmt.parse_manifest(
            _manifest(
                sections=[
                    {
                        "name": "secrets",
                        "part": 1,
                        "parts": 1,
                        "path": "sections/secrets.json",
                        "records": 0,
                        "bytes": 2,
                        "sha256": "a" * 64,
                    }
                ]
            ),
            supported_schema=44,
        )


def test_section_writing_chunks_and_reads_back() -> None:
    buffer = io.BytesIO()
    rows = [{"i": index} for index in range(7)]
    with zipfile.ZipFile(buffer, "w") as archive:
        metas = fmt.write_sections(archive, "notes", rows, chunk=3)
        assert len(metas) == 3
        assert [meta.records for meta in metas] == [3, 3, 1]
        read = []
        for meta in metas:
            read.extend(fmt.read_section(archive, meta))
    assert read == rows


def test_section_checksum_mismatch_is_rejected() -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        metas = fmt.write_sections(archive, "notes", [{"i": 1}])
        meta = metas[0]
        tampered = fmt.SectionMeta(
            name=meta.name,
            part=meta.part,
            parts=meta.parts,
            path=meta.path,
            records=meta.records,
            bytes=meta.bytes,
            sha256="0" * 64,
        )
        with pytest.raises(ValueError):
            fmt.read_section(archive, tampered)


def test_value_codec_preserves_uuid_datetime_and_bytes() -> None:
    identifier = uuid4()
    instant = datetime(2026, 11, 17, 10, 30, tzinfo=UTC)
    encoded = fmt.encode_value(
        {"id": identifier, "at": instant, "blob": b"\x00\x01"}
    )
    assert encoded["id"] == str(identifier)
    assert encoded["at"] == "2026-11-17T10:30:00+00:00"
    decoded = fmt.decode_value(encoded)
    assert decoded["blob"] == b"\x00\x01"


def test_load_archive_rejects_path_traversal() -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(
            "manifest.json",
            json.dumps(
                _manifest(
                    sections=[
                        {
                            "name": "notes",
                            "part": 1,
                            "parts": 1,
                            "path": "../notes.json",
                            "records": 0,
                            "bytes": 2,
                            "sha256": "a" * 64,
                        }
                    ]
                )
            ),
        )
        archive.writestr("../notes.json", "[]")
    with pytest.raises(ArchiveFormatError):
        load_archive(io.BytesIO(buffer.getvalue()))


def test_private_tables_are_never_section_names() -> None:
    assert fmt.PRIVATE_OR_DERIVED & set(fmt.SECTION_NAMES) == set()
    assert "users" not in fmt.SECTION_NAMES
    assert "api_tokens" not in fmt.SECTION_NAMES


def test_unique_definitions_prefers_active_then_newest() -> None:
    from fsrs_cards_api.modules.import_export.archive_import import (
        _unique_definitions,
    )

    note_id = "note-1"
    definitions = [
        {
            "card_definition_id": "old-deleted",
            "note_id": note_id,
            "template_key": "mc_single",
            "ordinal": 0,
            "created_at": "2026-11-12T19:11:07+00:00",
            "deleted_at": "2026-11-12T19:11:07+00:00",
        },
        {
            "card_definition_id": "active",
            "note_id": note_id,
            "template_key": "mc_single",
            "ordinal": 0,
            "created_at": "2026-11-13T05:47:25+00:00",
            "deleted_at": None,
        },
        {
            "card_definition_id": "newest-deleted",
            "note_id": note_id,
            "template_key": "other",
            "ordinal": 0,
            "created_at": "2026-11-14T05:47:25+00:00",
            "deleted_at": "2026-11-14T05:47:25+00:00",
        },
    ]
    kept = {item["card_definition_id"] for item in _unique_definitions(definitions)}
    assert kept == {"active", "newest-deleted"}
