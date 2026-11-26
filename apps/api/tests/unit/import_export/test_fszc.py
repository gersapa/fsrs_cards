"""FSZC container parsing and safety rules."""

from __future__ import annotations

import io
import json
import zipfile

import pytest

from fsrs_cards_api.modules.import_export import fszc as fszc_module
from fsrs_cards_api.modules.import_export.errors import (
    ContainerFormatError,
    ContainerTooLarge,
    UnsupportedContainerVersion,
)
from fsrs_cards_api.modules.import_export.fszc import parse_container
from tests.support import PNG_1X1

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

_GUID = "0193a7c2-7d4e-7b21-9a10-4f8c2d6e1b33"


def _zip(entries: list[tuple[str, bytes]], **kwargs: object) -> io.BytesIO:
    names = {name for name, _ in entries}
    if "note_type.json" not in names:
        manifest = next(
            (
                name
                for name in names
                if name == "manifest.json"
                or name.endswith("/manifest.json")
            ),
            None,
        )
        if manifest is not None:
            prefix = manifest[: -len("manifest.json")]
            entries = [
                *entries,
                (f"{prefix}note_type.json", _json(_NOTE_TYPE_DOC)),
            ]
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", **kwargs) as archive:  # type: ignore[arg-type]
        for name, data in entries:
            archive.writestr(name, data)
    buffer.seek(0)
    return buffer


def _json(value: object) -> bytes:
    return json.dumps(value).encode("utf-8")


def _manifest(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "format": "fsrs-cards-container",
        "format_version": 2,
        "qbank_id": "uworld_step1",
        "year": "2026",
        "note_type": "note_type.json",
        "record_count": 1,
        "media": [],
    }
    payload.update(overrides)
    return payload


def _record(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "guid": _GUID,
        "fields": {
            "front": "Question?",
            "choice_1": "a) one",
            "choice_2": "b) two",
            "correct": "(b)",
            "question_id": "12345",
        },
        "tags": ["uworld::cardio"],
    }
    payload.update(overrides)
    return payload


def _basic(record: object | None = None, **manifest: object) -> io.BytesIO:
    return _zip(
        [
            ("manifest.json", _json(_manifest(**manifest))),
            ("records/0001.json", _json(_record() if record is None else record)),
        ]
    )


def test_parses_a_single_record_and_assets() -> None:
    import hashlib

    sha = hashlib.sha256(PNG_1X1).hexdigest()
    buffer = _zip(
        [
            (
                "set/manifest.json",
                _json(
                    _manifest(
                        media=[
                            {
                                "path": "media/stem.png",
                                "sha256": sha,
                                "byte_size": len(PNG_1X1),
                            }
                        ]
                    )
                ),
            ),
            ("set/records/0001.json", _json(
                _record(
                    fields={
                        "front": "Question ![stem](asset:media/stem.png)",
                        "choice_1": "a) one",
                        "choice_2": "b) two",
                        "correct": "(b)",
                        "question_id": "12345",
                    }
                )
            )),
            ("set/media/stem.png", PNG_1X1),
            ("set/__MACOSX/._stem.png", b"junk"),
        ]
    )
    container = parse_container(buffer)
    assert container.note_type_hint == "Uworld tests"
    assert container.record_count == 1
    assert container.root_prefix == "set/"
    assert container.media_bytes == len(PNG_1X1)
    assert len(container.media) == 1
    assert len(container.records) == 1
    assert container.records[0].asset_paths == ("media/stem.png",)
    assert container.records[0].tags == ("uworld::cardio",)
    assert container.warnings == ()


def test_rejects_wrong_format_and_newer_version() -> None:
    with pytest.raises(ContainerFormatError):
        parse_container(_basic(format="something-else"))  # type: ignore[arg-type]
    with pytest.raises(UnsupportedContainerVersion):
        parse_container(_basic(format_version=4))


def test_rejects_record_count_mismatch() -> None:
    with pytest.raises(ContainerFormatError, match="record_count"):
        parse_container(_basic(record_count=2))


def test_rejects_missing_or_extra_manifest_and_media() -> None:
    with pytest.raises(ContainerFormatError, match="manifest"):
        parse_container(_zip([("readme.txt", b"x")]))
    with pytest.raises(ContainerFormatError, match="listed but missing"):
        parse_container(
            _basic(
                media=[
                    {
                        "path": "media/stem.png",
                        "sha256": "0" * 64,
                        "byte_size": 1,
                    }
                ]
            )
        )


def test_rejects_mixed_roots_and_duplicate_entries() -> None:
    with pytest.raises(ContainerFormatError, match="different top-level"):
        parse_container(
            _zip(
                [
                    ("set/manifest.json", _json(_manifest())),
                    ("set/records/0001.json", _json(_record())),
                    ("other/file.txt", b"x"),
                ]
            )
        )
    with pytest.raises(ContainerFormatError, match="Duplicate"):
        parse_container(
            _zip(
                [
                    ("manifest.json", _json(_manifest())),
                    ("records/0001.json", _json(_record())),
                    ("records/0001.json", _json(_record())),
                ]
            )
        )


def test_rejects_unsafe_paths_and_unsupported_compression() -> None:
    with pytest.raises(ContainerFormatError, match="Unsafe entry name"):
        parse_container(_zip([("../evil", b"x")]))
    with pytest.raises(ContainerFormatError, match="compression"):
        parse_container(
            _zip(
                [
                    ("manifest.json", _json(_manifest())),
                    ("records/0001.json", _json(_record())),
                ],
                compression=zipfile.ZIP_BZIP2,
            )
        )


def test_container_size_caps_are_4gb_and_6gib() -> None:
    assert fszc_module.MAX_CONTAINER_BYTES == 4_000_000_000
    assert fszc_module.MAX_UNCOMPRESSED_BYTES == 6 * 1024**3
    assert fszc_module.MAX_UNCOMPRESSED_BYTES > fszc_module.MAX_CONTAINER_BYTES


def test_container_caps_are_20000_entries_and_10000_records() -> None:
    # The entry cap must leave room for every record plus the manifest and media.
    assert fszc_module.MAX_RECORDS == 10_000
    assert fszc_module.MAX_ENTRIES == 20_000


def test_rejects_a_container_over_the_entry_cap(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(fszc_module, "MAX_ENTRIES", 1)
    with pytest.raises(ContainerFormatError, match="entries"):
        parse_container(_basic())


def test_rejects_a_manifest_record_count_over_the_cap() -> None:
    with pytest.raises(ContainerFormatError, match="record_count"):
        parse_container(_basic(record_count=10_001))


class _SizedFile(io.BytesIO):
    """A seekable stream that reports an arbitrary size without allocating it."""

    def __init__(self, size: int) -> None:
        super().__init__()
        self._size = size

    def seek(self, offset: int, whence: int = 0) -> int:
        if whence == 2:
            self._pos = max(0, self._size + offset)
        elif whence == 1:
            self._pos = max(0, self._pos + offset)
        else:
            self._pos = max(0, offset)
        return self._pos

    def tell(self) -> int:
        return self._pos

    def read(self, size: int = -1) -> bytes:
        return b""


def test_a_container_at_the_size_cap_is_not_rejected_for_size() -> None:
    # It still fails as a malformed ZIP, which proves the size gate passed.
    with pytest.raises(ContainerFormatError):
        parse_container(_SizedFile(fszc_module.MAX_CONTAINER_BYTES))


def test_a_container_one_byte_over_the_size_cap_is_rejected() -> None:
    with pytest.raises(ContainerTooLarge):
        parse_container(_SizedFile(fszc_module.MAX_CONTAINER_BYTES + 1))


def test_rejects_a_container_over_the_size_cap(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    buffer = _basic()
    monkeypatch.setattr(
        "fsrs_cards_api.modules.import_export.fszc.MAX_CONTAINER_BYTES", 10
    )
    with pytest.raises(ContainerTooLarge):
        parse_container(buffer)


def test_collects_record_errors_instead_of_failing_the_container() -> None:
    buffer = _zip(
        [
            ("manifest.json", _json(_manifest(record_count=2))),
            (
                "records/0001.json",
                _json(
                    _record(
                        fields={
                            "front": "Question?",
                            "choice_1": "a) one",
                            "choice_2": "b) two",
                            "correct": "(b)",
                            "question_id": "12345",
                            "front_extra": "asset:media/missing.png",
                        }
                    )
                ),
            ),
            ("records/0002.json", b"not json"),
        ]
    )
    container = parse_container(buffer)
    assert len(container.records) == 0
    assert [error.code for error in container.record_errors] == [
        "invalid_record",
        "invalid_record",
    ]
    assert "Unknown media asset" in container.record_errors[0].message


def test_validates_identity_and_scalar_fields() -> None:
    buffer = _zip(
        [
            ("manifest.json", _json(_manifest())),
            ("records/0001.json", _json(_record(guid="not-a-uuid"))),
        ]
    )
    container = parse_container(buffer)
    assert container.record_errors[0].code == "invalid_record"
    assert "UUID" in container.record_errors[0].message


def test_warns_about_unknown_entries_and_unused_media() -> None:
    import hashlib

    sha = hashlib.sha256(PNG_1X1).hexdigest()
    buffer = _zip(
        [
            ("manifest.json", _json(_manifest(
                media=[{"path": "media/stem.png", "sha256": sha}]
            ))),
            ("records/0001.json", _json(_record())),
            ("media/stem.png", PNG_1X1),
            ("notes.txt", b"x"),
        ]
    )
    container = parse_container(buffer)
    assert any("notes.txt" in warning for warning in container.warnings)
    assert any("not used" in warning for warning in container.warnings)


def test_tag_boundaries_are_record_errors() -> None:
    buffer = _zip(
        [
            ("manifest.json", _json(_manifest(record_count=3))),
            ("records/0001.json", _json(_record(tags=["x" * 512]))),
            ("records/0002.json", _json(_record(tags=["y" * 513]))),
            (
                "records/0003.json",
                _json(_record(tags=[f"tag-{index}" for index in range(1_001)])),
            ),
        ]
    )
    container = parse_container(buffer)
    assert len(container.records) == 1
    assert container.records[0].tags == ("x" * 512,)
    assert len(container.record_errors) == 2
    assert any("512" in error.message for error in container.record_errors)
    assert any("1,000" in error.message for error in container.record_errors)
