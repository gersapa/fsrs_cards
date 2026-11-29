"""FSZC source fill and tag-boundary behavior."""

from __future__ import annotations

import io
import json
import uuid
import zipfile
from collections.abc import Sequence

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.models import NoteTypeFieldEdit
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.schemas import (
    FszcImportOptionsSchema,
)
from fsrs_cards_api.modules.import_export.service import TransferService

_GUID_NAMESPACE = uuid.UUID("0193a7c2-7d4e-7b21-9a10-4f8c2d6e1b33")


def _guid(name: str) -> str:
    return str(uuid.uuid5(_GUID_NAMESPACE, name))


_NOTE_TYPE_DOC = {
    "format": "fsrs-cards-note-type",
    "format_version": 1,
    "note_type": {
        "name": "FSZC source test",
        "schema_version": 1,
        "fields": [
            {"name": "front", "required": True, "ordinal": 0},
            {"name": "choice_1", "required": True, "ordinal": 1},
            {"name": "choice_2", "required": True, "ordinal": 2},
            {"name": "correct", "required": True, "ordinal": 3},
            {"name": "source", "required": False, "ordinal": 4},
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


def _base_fields(**overrides: str) -> dict[str, str]:
    fields = {
        "front": "Question",
        "choice_1": "a) one",
        "choice_2": "b) two",
        "correct": "(b)",
        "question_id": "uw-1",
    }
    fields.update(overrides)
    return fields


def _container(
    records: Sequence[dict[str, object]],
    *,
    source: str | None = None,
) -> bytes:
    manifest: dict[str, object] = {
        "format": "fsrs-cards-container",
        "format_version": 2,
        "qbank_id": "uworld_step1",
        "year": "2026",
        "note_type": "note_type.json",
        "record_count": len(records),
        "media": [],
    }
    if source is not None:
        manifest["source"] = source
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("note_type.json", json.dumps(_NOTE_TYPE_DOC))
        for index, record in enumerate(records, start=1):
            archive.writestr(
                f"records/{index:04d}.json", json.dumps(record)
            )
    return buffer.getvalue()


def _record(
    *,
    key: str = "uw-1",
    fields: dict[str, str] | None = None,
    tags: Sequence[str] = (),
) -> dict[str, object]:
    payload: dict[str, object] = {
        "guid": _guid(key),
        "fields": fields or _base_fields(),
    }
    if tags:
        payload["tags"] = list(tags)
    return payload


def _add_field(
    content: ContentService,
    user: UserId,
    note_type_id,
    name: str,
):
    note_type = content.get_note_type(user, note_type_id)
    edits = [
        NoteTypeFieldEdit(
            name=field.name,
            original_name=field.name,
            collapsed=field.collapsed,
            exclude_from_search=field.exclude_from_search,
        )
        for field in note_type.fields
    ]
    edits.append(NoteTypeFieldEdit(name=name))
    return content.update_note_type_fields(
        user,
        note_type.id,
        fields=edits,
        sort_field_index=0,
    )


def _qbank_type(content: ContentService, user: UserId) -> str:
    note_type = content.create_note_type(user, "FSZC source test", "multiple_choice")
    # Multiple Choice ships with the source field; only the question id is
    # specific to this fixture.
    updated = _add_field(content, user, note_type.id, "question_id")
    return updated.key


def _without_source(
    content: ContentService,
    user: UserId,
    note_type_id,
):
    note_type = content.get_note_type(user, note_type_id)
    edits = [
        NoteTypeFieldEdit(
            name=field.name,
            original_name=field.name,
            collapsed=field.collapsed,
            exclude_from_search=field.exclude_from_search,
        )
        for field in note_type.fields
        if field.name != "source"
    ]
    edits.append(NoteTypeFieldEdit(name="question_id"))
    return content.update_note_type_fields(
        user,
        note_type.id,
        fields=edits,
        sort_field_index=0,
    )


def _options(
    content: ContentService,
    user: UserId,
    note_type: str,
    *,
    source: str | None = None,
    replace: bool = False,
) -> FszcImportOptionsSchema:
    return FszcImportOptionsSchema(
        note_type=note_type,
        deck_id=content.list_decks(user)[0].id,
        source=source,
        replace_existing_source=replace,
    )


def _notes(content: ContentService, user: UserId):
    deck_id = content.list_decks(user)[0].id
    return content.list_notes(user, deck_id=deck_id, limit=50).items


def _import(
    transfer: TransferService,
    user: UserId,
    data: bytes,
    options: FszcImportOptionsSchema,
):
    return transfer.import_fszc(user, io.BytesIO(data), options=options)


def test_manifest_source_fills_an_empty_source(
    content: ContentService,
    user: UserId,
    transfer: TransferService,
) -> None:
    note_type = _qbank_type(content, user)
    report, counts = _import(
        transfer,
        user,
        _container([_record()], source="UWorld Step 1"),
        _options(content, user, note_type),
    )
    assert report.added == 1
    assert counts["source_filled"] == 1
    assert _notes(content, user)[0].note.fields["source"] == "UWorld Step 1"


def test_import_source_wins_only_when_the_record_has_none(
    content: ContentService,
    user: UserId,
    transfer: TransferService,
) -> None:
    note_type = _qbank_type(content, user)
    data = _container(
        [
            _record(key="uw-1", fields=_base_fields(source="Per record")),
            _record(key="uw-2"),
        ]
    )
    report, counts = _import(
        transfer,
        user,
        data,
        _options(content, user, note_type, source="Import source"),
    )
    assert report.added == 2
    assert counts["source_kept"] == 1
    assert counts["source_filled"] == 1
    by_guid = {note.note.guid: note for note in _notes(content, user)}
    assert by_guid[_guid("uw-1")].note.fields["source"] == "Per record"
    assert by_guid[_guid("uw-2")].note.fields["source"] == "Import source"


def test_replace_existing_source_overrides_non_empty_values(
    content: ContentService,
    user: UserId,
    transfer: TransferService,
) -> None:
    note_type = _qbank_type(content, user)
    first = _container(
        [_record(fields=_base_fields(source="Old source"))]
    )
    _import(transfer, user, first, _options(content, user, note_type))
    report, counts = _import(
        transfer,
        user,
        first,
        _options(content, user, note_type, source="New source", replace=True),
    )
    assert report.updated == 1
    assert counts["source_replaced"] == 1
    assert _notes(content, user)[0].note.fields["source"] == "New source"


def test_omitted_source_preserves_the_existing_value(
    content: ContentService,
    user: UserId,
    transfer: TransferService,
) -> None:
    note_type = _qbank_type(content, user)
    first = _container([_record(fields=_base_fields(source="Existing"))])
    _import(transfer, user, first, _options(content, user, note_type))
    _import(transfer, user, _container([_record()]), _options(content, user, note_type))
    assert _notes(content, user)[0].note.fields["source"] == "Existing"


def test_explicit_empty_source_clears_it(
    content: ContentService,
    user: UserId,
    transfer: TransferService,
) -> None:
    note_type = _qbank_type(content, user)
    first = _container([_record(fields=_base_fields(source="Existing"))])
    _import(transfer, user, first, _options(content, user, note_type))
    report, counts = _import(
        transfer,
        user,
        _container([_record(fields=_base_fields(source=""))]),
        _options(content, user, note_type),
    )
    assert report.updated == 1
    assert counts["source_missing"] == 1
    assert _notes(content, user)[0].note.fields["source"] == ""


def test_target_without_a_source_field_ignores_the_option(
    content: ContentService,
    user: UserId,
    transfer: TransferService,
) -> None:
    note_type = content.create_note_type(user, "Plain MC", "multiple_choice")
    note_type = _without_source(content, user, note_type.id)
    report, counts = _import(
        transfer,
        user,
        _container([_record()]),
        _options(content, user, note_type.key, source="Ignored"),
    )
    assert report.added == 1
    assert counts["source_filled"] == 0
    assert "source" not in _notes(content, user)[0].note.fields


def test_tag_boundaries_are_record_errors(
    content: ContentService,
    user: UserId,
    transfer: TransferService,
) -> None:
    note_type = _qbank_type(content, user)
    report, counts = _import(
        transfer,
        user,
        _container(
            [
                _record(key="uw-1", tags=("x" * 512,)),
                _record(key="uw-2", tags=("y" * 513,)),
                _record(
                    key="uw-3",
                    tags=tuple(f"tag-{index}" for index in range(1_001)),
                ),
            ]
        ),
        _options(content, user, note_type),
    )
    assert report.added == 1
    assert counts["source_missing"] == 1
    assert report.errors_total == 2
    assert {error.code for error in report.errors} == {"invalid_record"}
    assert any("512" in error.message for error in report.errors)
    assert any("1,000" in error.message for error in report.errors)
