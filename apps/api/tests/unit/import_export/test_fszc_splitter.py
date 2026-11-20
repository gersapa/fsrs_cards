"""The standalone .fszc splitter: validation, packing, writing, verification."""

from __future__ import annotations

import hashlib
import json
import uuid
import zipfile
from pathlib import Path

import pytest

from fsrs_cards_api.modules.import_export import fszc as backend
from fsrs_cards_api.modules.import_export.fszc import (
    ParsedContainer,
    parse_container,
)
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
            {"name": "question_id", "required": True, "ordinal": 4},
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


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _media(tag: str, size: int = 20_000) -> bytes:
    marker = tag.encode("utf-8")
    padding = max(0, size - len(PNG_1X1) - len(marker))
    return PNG_1X1 + marker + b"\x00" * padding


def _record(source_id: str, assets: list[str] | None = None) -> bytes:
    fields = {
        "front": f"Question {source_id}",
        "choice_1": "a) one",
        "choice_2": "b) two",
        "correct": "(a)",
        "question_id": source_id,
    }
    if assets:
        fields["front"] += " " + " ".join(
            f"asset:{path}" for path in assets
        )
    return json.dumps(
        {
            "guid": str(uuid.uuid5(_GUID_NAMESPACE, source_id)),
            "fields": fields,
            "tags": ["set::test"],
        }
    ).encode("utf-8")


def _source(
    path: Path,
    records: dict[str, bytes],
    media: dict[str, bytes],
    *,
    note_type: str = "Uworld tests",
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
                "sha256": _sha(data),
                "byte_size": len(data),
                "mime_type": "image/png",
            }
            for media_path, data in media.items()
        ],
    }
    with zipfile.ZipFile(path, "w", allowZip64=True) as archive:
        archive.writestr("manifest.json", json.dumps(manifest).encode())
        archive.writestr("note_type.json", json.dumps(_NOTE_TYPE_DOC).encode())
        for name, data in records.items():
            archive.writestr(f"records/{name}", data)
        for media_path, data in media.items():
            archive.writestr(media_path, data)
    return path


def _parse_parts(output_dir: Path) -> list[tuple[Path, ParsedContainer]]:
    parts = sorted(output_dir.glob("*.part*.fszc"))
    parsed: list[tuple[Path, ParsedContainer]] = []
    for part in parts:
        with part.open("rb") as stream:
            parsed.append((part, parse_container(stream)))
    return parsed


def test_constants_and_asset_pattern_match_the_backend() -> None:
    assert split.FSZC_FORMAT == backend.FSZC_FORMAT
    assert split.FSZC_FORMAT_VERSION == backend.FSZC_FORMAT_VERSION
    assert split.MAX_CONTAINER_BYTES == backend.MAX_CONTAINER_BYTES
    assert split.MAX_UNCOMPRESSED_BYTES == backend.MAX_UNCOMPRESSED_BYTES
    assert split.MAX_ENTRIES == backend.MAX_ENTRIES
    assert split.MAX_RECORDS == backend.MAX_RECORDS
    assert split.MAX_MANIFEST_BYTES == backend.MAX_MANIFEST_BYTES
    assert split.MAX_RECORD_JSON_BYTES == backend.MAX_RECORD_JSON_BYTES
    assert split._ASSET_PATTERN.pattern == backend._ASSET_PATTERN.pattern


def test_splits_into_multiple_valid_stored_volumes(tmp_path: Path) -> None:
    records = {
        f"{index:04d}.json": _record(
            f"id-{index}", [f"media/{index}.png"]
        )
        for index in range(1, 6)
    }
    media = {
        f"media/{index}.png": _media(f"image-{index}", 30_000)
        for index in range(1, 6)
    }
    source = _source(tmp_path / "uworld.fszc", records, media)
    output = tmp_path / "set"

    result = split.split(
        source,
        part_size=64 * 1024,
        output_dir=output,
        force=True,
    )

    assert len(result.parts) >= 2
    assert result.manifest_path is None
    first = next(output.glob("*.part01.fszc"))
    with zipfile.ZipFile(first) as archive:
        first_manifest = json.loads(archive.read("manifest.json"))
    assert first_manifest["set"]["part"] == 1
    assert first_manifest["set"]["part_count"] == len(result.parts)
    assert len(first_manifest["set"]["parts"]) == len(result.parts)
    assert first_manifest["set"]["parts"][0]["sha256"] == "0" * 64
    other = next(path for path in output.glob("*.part02.fszc"))
    with zipfile.ZipFile(other) as archive:
        other_manifest = json.loads(archive.read("manifest.json"))
    assert other_manifest["set"]["part"] == 2
    assert "parts" not in other_manifest["set"]
    assert not list(output.glob("*.json"))
    parsed = _parse_parts(output)
    assert len(parsed) == len(result.parts)
    seen_ids: set[str] = set()
    for path, container in parsed:
        assert path.stat().st_size <= 64 * 1024
        assert container.record_count >= 1
        for record in container.records:
            question_id = record.fields.get("question_id")
            if question_id is not None:
                seen_ids.add(question_id)
        with zipfile.ZipFile(path) as archive:
            for info in archive.infolist():
                expected = (
                    zipfile.ZIP_STORED
                    if info.filename.startswith("media/")
                    else zipfile.ZIP_DEFLATED
                )
                assert info.compress_type == expected
    assert seen_ids == {f"id-{index}" for index in range(1, 6)}


def test_shared_media_is_in_every_volume_that_needs_it(tmp_path: Path) -> None:
    shared = "media/shared.png"
    middle = "media/middle.png"
    records = {
        "0001.json": _record("one", [shared]),
        "0002.json": _record("two", [middle]),
        "0003.json": _record("three", [shared]),
    }
    media = {
        shared: _media("shared", 40_000),
        middle: _media("middle", 40_000),
    }
    source = _source(tmp_path / "uworld.fszc", records, media)
    output = tmp_path / "set"

    result = split.split(
        source, part_size=64 * 1024, output_dir=output, force=True
    )

    assert len(result.parts) == 3
    with_shared = 0
    for path in output.glob("*.part*.fszc"):
        with zipfile.ZipFile(path) as archive:
            manifest = json.loads(archive.read("manifest.json"))
            paths = [item["path"] for item in manifest["media"]]
            if shared in paths:
                with_shared += 1
                assert shared in archive.namelist()
            if middle in paths:
                assert middle in archive.namelist()
    assert with_shared == 2


def test_unreferenced_media_is_dropped_with_a_warning(
    tmp_path: Path,
) -> None:
    records = {"0001.json": _record("one", ["media/used.png"])}
    media = {
        "media/used.png": _media("used", 2_000),
        "media/orphan.png": _media("orphan", 2_000),
    }
    source = _source(tmp_path / "uworld.fszc", records, media)
    output = tmp_path / "set"

    result = split.split(
        source, part_size=64 * 1024, output_dir=output, force=True
    )

    assert any("unreferenced" in warning for warning in result.warnings)
    for path in output.glob("*.part*.fszc"):
        with zipfile.ZipFile(path) as archive:
            assert "media/used.png" in archive.namelist()
            assert "media/orphan.png" not in archive.namelist()


def test_record_without_media_packs(tmp_path: Path) -> None:
    records = {
        f"{index:04d}.json": _record(f"plain-{index}")
        for index in range(1, 11)
    }
    source = _source(tmp_path / "uworld.fszc", records, {})
    output = tmp_path / "set"

    result = split.split(
        source, part_size=64 * 1024, output_dir=output, force=True
    )

    assert len(result.parts) == 1
    with zipfile.ZipFile(next(output.glob("*.part01.fszc"))) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest["record_count"] == 10
        assert manifest["media"] == []


def test_a_record_larger_than_the_part_cap_raises(
    tmp_path: Path,
) -> None:
    records = {"0001.json": _record("huge", ["media/huge.png"])}
    media = {"media/huge.png": _media("huge", 100_000)}
    source = _source(tmp_path / "uworld.fszc", records, media)
    output = tmp_path / "set"

    with pytest.raises(split.OversizedRecordError):
        split.split(
            source, part_size=64 * 1024, output_dir=output, force=True
        )

    assert not output.exists() or not list(output.glob("*.part*.fszc"))


def test_existing_output_requires_force(tmp_path: Path) -> None:
    records = {"0001.json": _record("one")}
    source = _source(tmp_path / "uworld.fszc", records, {})
    output = tmp_path / "set"
    split.split(source, part_size=64 * 1024, output_dir=output, force=True)

    with pytest.raises(split.OutputExistsError):
        split.split(source, part_size=64 * 1024, output_dir=output)

    # A forced rerun replaces the set and removes stale parts.
    stale = output / "uworld.part99.fszc"
    stale.write_bytes(b"stale")
    split.split(source, part_size=64 * 1024, output_dir=output, force=True)
    assert not stale.exists()
    assert list(output.glob("*.part01.fszc"))


def test_dry_run_writes_nothing(tmp_path: Path) -> None:
    records = {"0001.json": _record("one")}
    source = _source(tmp_path / "uworld.fszc", records, {})
    output = tmp_path / "set"

    result = split.split(
        source, part_size=64 * 1024, output_dir=output, dry_run=True
    )

    assert result.dry_run is True
    assert result.parts == ()
    assert not output.exists()


def test_output_is_deterministic(tmp_path: Path) -> None:
    records = {
        "0001.json": _record("one", ["media/a.png"]),
        "0002.json": _record("two", ["media/b.png"]),
    }
    media = {
        "media/a.png": _media("a", 20_000),
        "media/b.png": _media("b", 20_000),
    }
    source = _source(tmp_path / "uworld.fszc", records, media)
    first = split.split(
        source, part_size=64 * 1024, output_dir=tmp_path / "one", force=True
    )
    second = split.split(
        source, part_size=64 * 1024, output_dir=tmp_path / "two", force=True
    )

    assert [part.sha256 for part in first.parts] == [
        part.sha256 for part in second.parts
    ]
    first_01 = next((tmp_path / "one").glob("*.part01.fszc")).read_bytes()
    second_01 = next((tmp_path / "two").glob("*.part01.fszc")).read_bytes()
    assert first_01 == second_01


def test_verification_catches_a_corrupted_part(tmp_path: Path) -> None:
    records = {"0001.json": _record("one", ["media/a.png"])}
    media = {"media/a.png": _media("a", 20_000)}
    source_path = _source(tmp_path / "uworld.fszc", records, media)
    output = tmp_path / "set"
    split.split(source_path, part_size=64 * 1024, output_dir=output, force=True)

    part = next(output.glob("*.part01.fszc"))
    data = bytearray(part.read_bytes())
    data[40] ^= 0xFF
    part.write_bytes(bytes(data))

    with source_path.open("rb") as stream:
        with zipfile.ZipFile(stream) as archive:
            source = split.parse_source(source_path, archive)
    plans = split.plan_volumes(source, 64 * 1024)
    with pytest.raises(split.VerificationError):
        split.verify_part(part, source, plans[0], 64 * 1024)


def test_parse_source_rejects_unknown_assets(tmp_path: Path) -> None:
    records = {"0001.json": _record("one", ["media/missing.png"])}
    source = _source(tmp_path / "uworld.fszc", records, {})

    with pytest.raises(split.SplitError, match="unknown media"):
        with zipfile.ZipFile(source) as archive:
            split.parse_source(source, archive)


def test_parse_source_rejects_duplicate_and_unsafe_entries(
    tmp_path: Path,
) -> None:
    source = tmp_path / "bad.fszc"
    manifest = {
        "format": "fsrs-cards-container",
        "format_version": 1,
        "note_type": "Uworld tests",
        "record_count": 1,
        "media": [],
    }
    with zipfile.ZipFile(source, "w") as archive:
        archive.writestr("manifest.json", json.dumps(manifest).encode())
        archive.writestr("records/0001.json", _record("one"))
        archive.writestr("../evil.txt", b"x")

    with pytest.raises(split.SplitError, match="Unsafe"):
        with zipfile.ZipFile(source) as archive:
            split.parse_source(source, archive)
