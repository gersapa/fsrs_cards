"""Importer behavior: CSV, Library JSON, and inspect."""

from __future__ import annotations

import csv
import io
import json
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.database.schema import EXPECTED_SCHEMA_VERSION
from fsrs_cards_api.modules.content.errors import DeckNotFound
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.csv import CsvImportCommand
from fsrs_cards_api.modules.import_export.errors import (
    ExportScopeError,
    InvalidCsvRequest,
    LegacyJsonFormat,
    LibraryNotEmpty,
    RetiredNotesJsonFormat,
    UnsupportedLibrarySchema,
)
from fsrs_cards_api.modules.import_export.library_json import (
    _convert_note_types,
)
from fsrs_cards_api.modules.import_export.schemas import (
    CollectionScope,
    CsvInspectOut,
    DeckScope,
    LibraryJsonInspectOut,
    NotesScope,
    SearchScope,
)
from fsrs_cards_api.modules.import_export.service import TransferService
from fsrs_cards_api.modules.import_export.tag_list import format_tag_list
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    StartSessionCommand,
)
from tests.support import sqlite_url, upgrade


def _deck(content: ContentService, user: object, name: str = "Import"):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name=name,
        preset_id=preset_id,
    )


def _notes(content: ContentService, user: object, deck_id: object):
    return content.list_notes(
        user,  # type: ignore[arg-type]
        deck_id=deck_id,  # type: ignore[arg-type]
        limit=200,
    ).items


def _tabulated(content: str) -> str:
    """Convert a readable comma fixture to the Tab-only transfer grammar.

    Fixtures stay readable; the importer and exporter now accept Tab or Pipe
    only, so this keeps the integration tests on the real grammar.
    """
    if "\t" in content or "|" in content:
        return content
    rows = csv.reader(io.StringIO(content))
    output = io.StringIO()
    csv.writer(output, delimiter="\t", lineterminator="\n").writerows(rows)
    return output.getvalue()


def _csv(
    content: str,
    deck_id: object,
    *,
    note_type: str = "basic",
    field_columns: tuple[int | None, ...] = (0, 1),
    **kwargs: object,
) -> CsvImportCommand:
    return CsvImportCommand(
        content=_tabulated(content),
        note_type=note_type,
        deck_id=deck_id,  # type: ignore[arg-type]
        field_columns=field_columns,
        **kwargs,  # type: ignore[arg-type]
    )


def test_csv_adds_updates_and_is_idempotent(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            'front,back,tags,importance\nQ1,A1,t1,b\nQ2,A2,"t2,t3",c\n',
            deck.id,
            tags_column=2,
            importance_column=3,
        ),
    )
    assert (report.added, report.updated, report.errors) == (2, 0, ())
    notes = _notes(content, user, deck.id)
    assert {note.note.fields["front"] for note in notes} == {"Q1", "Q2"}
    first = next(note for note in notes if note.note.fields["front"] == "Q1")
    assert first.tags == ("t1",)
    assert first.note.importance == 2
    assert first.cards[0].importance == 2

    repeat = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            'front,back,tags,importance\nQ1,A1,t1,b\nQ2,A2,"t2,t3",c\n',
            deck.id,
            tags_column=2,
            importance_column=3,
        ),
    )
    assert (repeat.added, repeat.updated, repeat.unchanged) == (0, 0, 2)

    changed = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "front,back\nQ1,A1 changed\nQ2,A2\n",
            deck.id,
        ),
    )
    assert (changed.added, changed.updated, changed.unchanged) == (0, 1, 1)
    notes = _notes(content, user, deck.id)
    first = next(note for note in notes if note.note.fields["front"] == "Q1")
    assert first.note.fields["back"] == "A1 changed"
    assert first.tags == ("t1",)  # unmapped tags are preserved


def test_csv_imports_a_basic_note_without_an_answer(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv("front,back\nQuestion only,\n", deck.id),
    )
    assert (report.added, report.errors) == (1, ())
    note = _notes(content, user, deck.id)[0]
    assert note.note.fields == {
        "front": "Question only",
        "back": "",
        "source": "",
    }
    assert len(note.cards) == 1


def test_csv_without_guid_uses_first_field_and_modes(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    base = "front,back\nSame,First\n"
    assert transfer.import_csv(
        user, _csv(base, deck.id)  # type: ignore[arg-type]
    ).added == 1
    assert transfer.import_csv(
        user, _csv(base, deck.id)  # type: ignore[arg-type]
    ).unchanged == 1

    changed_back = "front,back\nSame,Second\n"
    report = transfer.import_csv(
        user, _csv(changed_back, deck.id)  # type: ignore[arg-type]
    )
    assert report.updated == 1
    note = _notes(content, user, deck.id)[0]
    assert note.note.fields["back"] == "Second"
    assert note.note.guid

    changed_front = "front,back\nDifferent,First\n"
    report = transfer.import_csv(
        user, _csv(changed_front, deck.id)  # type: ignore[arg-type]
    )
    assert report.added == 1

    ignored = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(base, deck.id, existing_notes="ignore"),
    )
    assert ignored.ignored == 1

    duplicated = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(base, deck.id, existing_notes="duplicate"),
    )
    assert duplicated.added == 1
    assert len(_notes(content, user, deck.id)) == 3


def test_csv_guid_updates_even_when_the_front_changes(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    first = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "guid,front,back\nG1,Before,Answer\n",
            deck.id,
            field_columns=(1, 2),
            guid_column=0,
        ),
    )
    assert first.added == 1
    second = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "guid,front,back\nG1,After,Answer changed\n",
            deck.id,
            field_columns=(1, 2),
            guid_column=0,
        ),
    )
    assert second.updated == 1
    notes = _notes(content, user, deck.id)
    assert len(notes) == 1
    assert notes[0].note.guid == "G1"
    assert notes[0].note.fields["front"] == "After"
    assert notes[0].note.fields["back"] == "Answer changed"


def test_duplicate_mode_assigns_a_fresh_guid(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    command = _csv(
        "guid,front,back\nDUP-1,Duplicate Q,Answer\n",
        deck.id,
        field_columns=(1, 2),
        guid_column=0,
        existing_notes="duplicate",
    )
    assert transfer.import_csv(user, command).added == 1  # type: ignore[arg-type]
    assert transfer.import_csv(user, command).added == 1  # type: ignore[arg-type]
    notes = _notes(content, user, deck.id)
    assert len(notes) == 2
    guids = {note.note.guid for note in notes}
    assert "DUP-1" not in guids
    assert len(guids) == 2


def test_csv_tags_all_and_updated(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "front,back,tags\nQ,A,one\n",
            deck.id,
            tags_column=2,
            tag_all=("all",),
        ),
    )
    note = _notes(content, user, deck.id)[0]
    assert set(note.tags) == {"one", "all"}

    transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "front,back,tags\nQ,A,two\n",
            deck.id,
            tags_column=2,
            tag_updated=("changed",),
        ),
    )
    note = _notes(content, user, deck.id)[0]
    assert set(note.tags) == {"one", "all", "two", "changed"}


def test_csv_column_errors_and_mapping_validation(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "front,back\nGood,Answer\nBroken,row,extra\n  ,Answer\n",
            deck.id,
        ),
    )
    assert report.added == 1
    assert report.errors_total == 2
    assert report.errors[0].row == 3
    assert "columns" in report.errors[0].message
    assert "required" in report.errors[1].message

    with pytest.raises(InvalidCsvRequest):
        transfer.import_csv(
            user,  # type: ignore[arg-type]
            _csv("front,back\nQ,A\n", deck.id, field_columns=(None, 1)),
        )
    with pytest.raises(InvalidCsvRequest):
        transfer.import_csv(
            user,  # type: ignore[arg-type]
            _csv(
                "front,back\nQ,A\n",
                deck.id,
                field_columns=(0, 0),
            ),
        )


def test_csv_multiple_choice_strict_prefixes(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    ok = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "front,choice_1,choice_2,correct\nCapital?,a. Paris,b. Rome,(a)\n",
            deck.id,
            note_type="multiple_choice",
            field_columns=(0, 1, 2, None, None, None, None, 3, None),
        ),
    )
    assert (ok.added, ok.errors) == (1, ())
    bad = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "front,choice_1,choice_2,correct\nCapital?,c. Paris,b. Rome,(a)\n",
            deck.id,
            note_type="multiple_choice",
            field_columns=(0, 1, 2, None, None, None, None, 3, None),
        ),
    )
    assert bad.added == 0
    assert "letter 'a'" in bad.errors[0].message


def test_library_json_revision_detects_stale_edits(
    tmp_path: Path,
    content: ContentService,
    user: object,
) -> None:
    source_deck = content.list_decks(user)[0]  # type: ignore[arg-type]
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    parameters = list(preset.scheduler.parameters)

    path = tmp_path / "library-stale.sqlite"
    url = sqlite_url(path)
    upgrade(url)
    target = create_app_context(database_url=url, environment="test")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)

        def document(back: str, revision: int) -> str:
            payload = _library_payload(
                source_deck.id,
                preset.id,
                parameters,
                guid="AI-EDIT-1",
            )
            note = payload["notes"][0]  # type: ignore[index]
            note["revision"] = revision  # type: ignore[index]
            note["fields"]["back"] = back  # type: ignore[index]
            return json.dumps(payload)

        def run(text: str, mode: str):
            return target.transfer_service.import_library_json(
                target_user,
                content=text,
                mode=mode,
                existing_notes="update",
                match_scope="notetype",
                tag_all=(),
                tag_updated=(),
            )

        mode, report, _counts = run(document("First answer", 1), "auto")
        assert mode == "restore"
        assert report.added == 1

        mode, report, _counts = run(document("AI improved answer", 1), "merge")
        assert mode == "merge"
        assert report.updated == 1
        note = target.content_service.list_notes(target_user).items[0].note
        assert note.revision == 2

        _mode, stale, _counts = run(document("Stale answer", 1), "merge")
        assert stale.errors_total == 1
        assert stale.errors[0].code == "stale_revision"
        note = target.content_service.list_notes(target_user).items[0].note
        assert note.fields["back"] == "AI improved answer"

        _mode, current, _counts = run(document("Second improvement", 2), "merge")
        assert current.updated == 1
        note = target.content_service.list_notes(target_user).items[0].note
        assert note.revision == 3
    finally:
        target.dispose()


def test_inspect_csv_and_json(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    csv_result = transfer.inspect_import(
        user,  # type: ignore[arg-type]
        content="front|back\nQ|A\nQ2|A2\n",
        note_type_key="basic",
        delimiter=None,
        has_header=None,
    )
    assert isinstance(csv_result, CsvInspectOut)
    assert csv_result.delimiter == "|"
    assert csv_result.delimiter_guessed is True
    assert csv_result.has_header is True
    assert csv_result.column_count == 2
    assert len(csv_result.preview) == 2

    with pytest.raises(RetiredNotesJsonFormat):
        transfer.inspect_import(
            user,  # type: ignore[arg-type]
            content=json.dumps(
                {
                    "format": "fsrs-cards-notes",
                    "format_version": 1,
                    "notes": [{"fields": {"front": "Q", "back": "A"}}],
                }
            ),
            note_type_key="basic",
            delimiter=None,
            has_header=None,
        )


def test_inspect_profiles_low_cardinality_columns(
    transfer: TransferService,
    user: object,
) -> None:
    long_value = "Q" * 130
    rows = ["note_type\tfront\tback"]
    rows.extend(
        f"type{index}\t{long_value}\tA{index}" for index in range(32)
    )
    rows.append("\tfallback\tA32")
    result = transfer.inspect_import(
        user,  # type: ignore[arg-type]
        content="\n".join(rows) + "\n",
        note_type_key="basic",
        delimiter=None,
        has_header=True,
    )
    assert isinstance(result, CsvInspectOut)
    profile = next(item for item in result.profiles if item.column == 0)
    assert profile.total == 32
    assert profile.truncated is True
    assert len(profile.values) == 31
    assert profile.blank_count == 1
    assert profile.values[0].value == "type0"
    assert profile.values[0].count == 1
    assert profile.values[0].samples[0][0] == "type0"
    assert profile.values[0].samples[0][1] == long_value
    # The long front column is not a note-type candidate.
    assert all(item.column != 1 for item in result.profiles)


def _library_payload(
    deck_id: object,
    preset_id: object,
    parameters: list[float],
    *,
    guid: str = "LIB1",
) -> dict[str, object]:
    stamp = "2026-11-03T00:00:00+00:00"
    return {
        "format": "fsrs-cards",
        "format_version": 2,
        "schema_version": 20,
        "exported_at": stamp,
        "note_types": [
            {
                "key": "basic",
                "builtin": True,
                "name": "Basic",
                "fields": [
                    {"name": "front", "required": True, "ordinal": 0},
                    {"name": "back", "required": True, "ordinal": 1},
                ],
                "templates": [
                    {
                        "key": "basic_forward",
                        "name": "Forward",
                        "ordinal": 0,
                        "render": {
                            "kind": "basic",
                            "question": "{{front}}",
                            "answer": "{{back}}",
                        },
                    }
                ],
            }
        ],
        "decks": [
            {
                "path": "Default",
                "deck_id": str(deck_id),
                "preset_id": str(preset_id),
                "position": 0,
            }
        ],
        "presets": [
            {
                "preset_id": str(preset_id),
                "name": "Default",
                "parameters": parameters,
                "desired_retention": 0.9,
                "learning_steps_seconds": [60, 600],
                "relearning_steps_seconds": [600],
                "maximum_interval": 36500,
                "enable_fuzzing": True,
                "new_per_day": 20,
                "reviews_per_day": 200,
                "version": 1,
            }
        ],
        "settings": {
            "timezone": "UTC",
            "day_start_hour": 4,
            "default_preset_id": str(preset_id),
            "version": 1,
        },
        "priority_labels": [
            {"priority": value, "label": str(value)} for value in range(1, 6)
        ],
        "notes": [
            {
                "guid": guid,
                "note_type": "basic",
                "deck": "Default",
                "fields": {"front": "Library Q", "back": "Library A"},
                "tags": ["library"],
                "cards": [
                    {
                        "card_id": str(uuid4()),
                        "template": "basic_forward",
                        "ordinal": 0,
                        "priority": 4,
                        "fsrs": {
                            "preset_id": str(preset_id),
                            "state": 1,
                            "step": 0,
                            "stability": 1.0,
                            "difficulty": 5.0,
                            "due": stamp,
                            "last_review": stamp,
                            "created_at": stamp,
                            "updated_at": stamp,
                            "reps": 1,
                            "lapses": 0,
                            "retention_override": None,
                            "version": 1,
                        },
                        "review_logs": [
                            {
                                "log_id": str(uuid4()),
                                "preset_version": 1,
                                "sequence": 0,
                                "parameters_hash": "parameters",
                                "rating": 3,
                                "review_time": stamp,
                                "study_day": "2026-11-03",
                                "timezone": "UTC",
                                "day_start_hour": 4,
                                "utc_offset_minutes": 0,
                                "elapsed_study_days": 0,
                                "elapsed_engine_days": 0,
                                "effective_desired_retention": 0.9,
                                "retention_source": "preset",
                                "state_before": 0,
                                "step_before": 0,
                                "stability_before": None,
                                "difficulty_before": None,
                                "state_after": 1,
                                "step_after": 0,
                                "stability_after": 1.0,
                                "difficulty_after": 5.0,
                                "scheduled_interval_days": 0,
                                "scheduled_interval_seconds": 60,
                                "duration_ms": 1000,
                                "created_at": stamp,
                            }
                        ],
                    }
                ],
            }
        ],
        "groups": [],
        "weight_profiles": [],
        "sessions": [],
    }


def test_library_json_restore_and_merge(
    tmp_path: Path,
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    source_deck = content.list_decks(user)[0]  # type: ignore[arg-type]
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    payload = _library_payload(
        source_deck.id,
        preset.id,
        list(preset.scheduler.parameters),
    )

    path = tmp_path / "library-target.sqlite"
    url = sqlite_url(path)
    upgrade(url)
    target = create_app_context(database_url=url, environment="test")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        mode, report, counts = target.transfer_service.import_library_json(
            target_user,
            content=json.dumps(payload),
            mode="auto",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert mode == "restore"
        assert report.added == 1
        assert counts["cards"] == 1
        imported = target.content_service.list_notes(target_user).items
        assert len(imported) == 1
        assert imported[0].note.guid == "LIB1"
        assert imported[0].note.fields["front"] == "Library Q"
        assert imported[0].cards[0].card.state.value == 1
        history = target.review_service.history(
            target_user,
            imported[0].cards[0].card.id,
        )
        assert len(history) == 1

        merge = target.transfer_service.import_library_json(
            target_user,
            content=json.dumps(payload),
            mode="merge",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert merge[1].unchanged == 1
        assert len(target.content_service.list_notes(target_user).items) == 1
    finally:
        target.dispose()


def test_restore_refuses_custom_structure_without_notes(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = content.list_decks(user)[0]  # type: ignore[arg-type]
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.create_deck(
        user,  # type: ignore[arg-type]
        name="Custom structure",
        preset_id=preset.id,
    )
    payload = _library_payload(
        deck.id,
        preset.id,
        list(preset.scheduler.parameters),
    )
    with pytest.raises(LibraryNotEmpty):
        transfer.import_library_json(
            user,  # type: ignore[arg-type]
            content=json.dumps(payload),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )


def test_library_json_rejections(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = content.list_decks(user)[0]  # type: ignore[arg-type]
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    payload = _library_payload(
        deck.id,
        preset.id,
        list(preset.scheduler.parameters),
    )
    content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Existing", "back": "Content"},
        ),
    )
    with pytest.raises(LibraryNotEmpty):
        transfer.import_library_json(
            user,  # type: ignore[arg-type]
            content=json.dumps(payload),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
    with pytest.raises(LegacyJsonFormat):
        transfer.import_library_json(
            user,  # type: ignore[arg-type]
            content=json.dumps({"format_version": 1, "library_schema_version": 8}),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
    newer = json.loads(json.dumps(payload))
    newer["schema_version"] = EXPECTED_SCHEMA_VERSION + 1
    with pytest.raises(UnsupportedLibrarySchema):
        transfer.import_library_json(
            user,  # type: ignore[arg-type]
            content=json.dumps(newer),
            mode="merge",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )

    library_inspect = transfer.inspect_import(
        user,  # type: ignore[arg-type]
        content=json.dumps(payload),
        note_type_key=None,
        delimiter=None,
        has_header=None,
    )
    assert isinstance(library_inspect, LibraryJsonInspectOut)
    assert library_inspect.can_restore is False


def test_library_json_export_round_trip(
    tmp_path: Path,
    content: ContentService,
    user: object,
    transfer: TransferService,
    sessions: object,
    reviews: object,
) -> None:
    deck = _deck(content, user, "Export round trip")
    content.update_deck(
        user,  # type: ignore[arg-type]
        deck.id,
        new_per_day=7,
        change_new_per_day=True,
        branch_importance_tenths=80,
    )
    content.set_deck_today_limits(
        user,  # type: ignore[arg-type]
        deck.id,
        new_per_day=1,
        reviews_per_day=None,
    )
    note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Export Q", "back": "Export A"},
            tags=("export",),
        ),
    )
    state = sessions.start_session(  # type: ignore[attr-defined]
        user,
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=SessionSettings(randomization_mode="off"),
            seed=3,
        ),
    )
    item = state.next_item
    assert item is not None
    reviews.submit(  # type: ignore[attr-defined]
        user,
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
        ),
    )
    sessions.delete_session(user, state.session.id)  # type: ignore[attr-defined]

    payload = transfer.export_json(user)  # type: ignore[arg-type]
    assert payload["format"] == "fsrs-cards"
    assert payload["format_version"] == 3
    assert payload["schema_version"] == 63
    exported_deck = next(
        item for item in payload["decks"] if item["deck_id"] == str(deck.id)
    )
    assert exported_deck["new_per_day"] == 7
    assert exported_deck["branch_importance_tenths"] == 80
    assert "importance_labels" in payload
    assert "card_importance" in payload
    assert "deck_daily_limits_today" not in payload
    exported_session = payload["sessions"][0]
    assert exported_session["deleted_at"] is not None
    exported = payload["notes"][0]
    assert exported["guid"] == note.note.guid
    assert exported["revision"] == note.note.revision
    assert exported["content_hash"] == note.note.content_hash
    assert exported["cards"][0]["review_logs"]

    path = tmp_path / "export-target.sqlite"
    url = sqlite_url(path)
    upgrade(url)
    target = create_app_context(database_url=url, environment="test")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        mode, report, counts = target.transfer_service.import_library_json(
            target_user,
            content=json.dumps(payload),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert mode == "restore"
        assert counts["notes"] == 1
        assert counts["cards"] == 1
        assert counts["review_logs"] == 1
        restored = target.content_service.list_notes(target_user).items
        assert len(restored) == 1
        assert restored[0].note.guid == note.note.guid
        assert restored[0].note.revision == note.note.revision
        assert restored[0].note.content_hash == note.note.content_hash
        assert target.review_service.history(
            target_user, restored[0].cards[0].card.id
        )
        restored_deck = next(
            item
            for item in target.content_service.list_decks(target_user)
            if item.id == deck.id
        )
        assert restored_deck.new_per_day == 7
        assert restored_deck.branch_importance_tenths == 80
        restored_today = target.content_service.get_deck_today_limits(
            target_user,
            deck.id,
        )
        assert restored_today.today_new_per_day is None
        # The recycle-bin state survives the round trip: the restored session
        # is absent from history but present in the bin.
        assert all(
            session.id != state.session.id
            for session in target.session_service.list_sessions(target_user)
        )
        assert any(
            session.id == state.session.id
            for session in target.session_service.list_sessions(
                target_user,
                deleted=True,
            )
        )
    finally:
        target.dispose()


def test_library_json_carries_the_quick_add_option(
    tmp_path: Path,
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user, "Quick add export")
    basic = next(
        note_type
        for note_type in content.list_note_types(user)  # type: ignore[arg-type]
        if note_type.key == "basic"
    )
    content.update_note_type_options(
        user,  # type: ignore[arg-type]
        basic.id,
        latex_header=basic.latex_header,
        latex_footer=basic.latex_footer,
        latex_svg=False,
        quick_add=False,
    )
    custom = content.create_note_type(
        user,  # type: ignore[arg-type]
        "Quick custom",
        "basic",
    )
    content.update_note_type_options(
        user,  # type: ignore[arg-type]
        custom.id,
        latex_header=custom.latex_header,
        latex_footer=custom.latex_footer,
        latex_svg=False,
        quick_add=True,
    )
    content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key=custom.key,
            deck_id=deck.id,
            fields={"front": "Quick Q", "back": "Quick A"},
        ),
    )

    payload = transfer.export_json(user)  # type: ignore[arg-type]
    basic_pref = next(
        pref for pref in payload["note_type_prefs"] if pref["key"] == "basic"
    )
    assert basic_pref["quick_add"] is False
    exported_custom = next(
        note_type
        for note_type in payload["note_types"]
        if note_type["key"] == custom.key
    )
    assert exported_custom["quick_add"] is True

    path = tmp_path / "quick-target.sqlite"
    url = sqlite_url(path)
    upgrade(url)
    target = create_app_context(database_url=url, environment="test")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        target.transfer_service.import_library_json(
            target_user,
            content=json.dumps(payload),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        restored = {
            note_type.key: note_type
            for note_type in target.content_service.list_note_types(target_user)
        }
        assert restored["basic"].quick_add is False
        assert restored[custom.key].quick_add is True
    finally:
        target.dispose()


def test_library_json_round_trip_rebuilds_field_mc_options(
    tmp_path: Path,
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user, "MC export round trip")
    content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="multiple_choice",
            deck_id=deck.id,
            fields={
                "front": "MC export question",
                "choice_1": "First",
                "choice_2": "Second",
                "correct": "a",
            },
        ),
    )
    payload = transfer.export_json(user)  # type: ignore[arg-type]
    exported = next(
        note for note in payload["notes"] if note["note_type"] == "multiple_choice"
    )
    assert exported["options"] is None

    path = tmp_path / "mc-export-target.sqlite"
    url = sqlite_url(path)
    upgrade(url)
    target = create_app_context(database_url=url, environment="test")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        target.transfer_service.import_library_json(
            target_user,
            content=json.dumps(payload),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        restored = next(
            note
            for note in target.content_service.list_notes(target_user).items
            if note.note.note_type_key == "multiple_choice"
        )
        assert [option.text for option in restored.options] == ["First", "Second"]
        assert [option.position for option in restored.options] == [0, 1]
        assert restored.options[0].is_correct is True
        assert restored.options[1].is_correct is False
    finally:
        target.dispose()


def test_csv_export_is_note_per_row_and_round_trips(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user, "CSV round trip")
    content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic_reversed",
            deck_id=deck.id,
            fields={"front": "Reversed Q", "back": "Reversed A"},
            tags=("csv",),
            importance_tier=3,
        ),
    )
    exported = transfer.export_csv(
        user,  # type: ignore[arg-type]
        deck_id=deck.id,
        note_type="basic_reversed",
        format="qa",
    )
    lines = exported.splitlines()
    assert "#separator:Tab" in lines
    header_index = next(
        index for index, line in enumerate(lines) if not line.startswith("#")
    )
    rows = list(csv.reader(lines[header_index:], delimiter="\t"))
    assert rows[0] == [
        "front",
        "back",
        "source",
        "note_guid",
        "tags",
        "importance",
        "retention",
    ]
    assert len(rows) == 2  # one note even though it has two cards
    assert rows[1][0:2] == ["Reversed Q", "Reversed A"]

    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        CsvImportCommand(
            content=exported,
            note_type="basic_reversed",
            deck_id=deck.id,
            field_columns=(0, 1, 2),
            guid_column=3,
            tags_column=4,
            importance_column=5,
            retention_column=6,
        ),
    )
    assert (report.added, report.updated, report.unchanged) == (0, 0, 1)


def test_legacy_full_csv_still_imports(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user, "Legacy full CSV")
    exported = (
        "note_guid,revision,content_hash,note_type,deck_path,tags,importance,"
        "retention,front,back\n"
        'LEGACY1,1,hash,basic,Import,"legacy,csv",b,,Legacy Q,Legacy A\n'
    )
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            exported,
            deck.id,
            field_columns=(8, 9),
            guid_column=0,
            tags_column=5,
            importance_column=6,
            retention_column=7,
        ),
    )
    assert report.added == 1
    note = _notes(content, user, deck.id)[0]
    assert note.note.guid == "LEGACY1"
    assert note.note.fields["front"] == "Legacy Q"
    assert set(note.tags) == {"legacy", "csv"}
    assert note.note.importance == 2
    assert note.cards[0].importance == 2


def test_transfer_api_exports_and_imports(
    client: TestClient,
    content: ContentService,
    user: object,
) -> None:
    deck = _deck(content, user, "API import")
    exported = client.get("/v1/export/json")
    assert exported.status_code == 200
    assert exported.json()["format"] == "fsrs-cards"
    assert exported.json()["format_version"] == 3
    assert client.get("/v1/export/csv").status_code == 405
    rejected = client.post(
        "/v1/export/csv",
        json={"scope": {"kind": "collection"}, "format": "full"},
    )
    assert rejected.status_code == 422

    inspected = client.post(
        "/v1/import/inspect",
        json={"content": "front\tback\nQ\tA\n", "note_type": "basic"},
    )
    assert inspected.status_code == 200, inspected.text
    assert inspected.json()["format"] == "csv"

    imported = client.post(
        "/v1/import/csv",
        json={
            "content": "front\tback\nHTTP\tQ\n",
            "note_type": "basic",
            "deck_id": str(deck.id),
            "field_columns": [0, 1],
        },
    )
    assert imported.status_code == 200, imported.text
    assert imported.json()["added"] == 1

    notes_json = client.post(
        "/v1/import/notes-json",
        json={
            "content": json.dumps(
                {
                    "format": "fsrs-cards-notes",
                    "format_version": 1,
                    "notes": [{"fields": {"front": "JSON Q", "back": "JSON A"}}],
                }
            ),
            "note_type": "basic",
            "deck_id": str(deck.id),
        },
    )
    assert notes_json.status_code == 404

    retired = client.post(
        "/v1/import/inspect",
        json={
            "content": json.dumps(
                {
                    "format": "fsrs-cards-notes",
                    "format_version": 1,
                    "notes": [{"fields": {"front": "JSON Q", "back": "JSON A"}}],
                }
            ),
            "note_type": "basic",
        },
    )
    assert retired.status_code == 422
    assert retired.json()["error"]["code"] == "notes_json_retired"

    legacy = client.post(
        "/v1/import/library-json",
        json={
            "content": json.dumps({"format_version": 1, "library_schema_version": 8}),
            "mode": "restore",
        },
    )
    assert legacy.status_code == 422
    assert legacy.json()["error"]["code"] == "legacy_json_format"


def _create_basic(
    content: ContentService,
    user: object,
    deck_id: object,
    front: str,
    back: str,
    *,
    tags: tuple[str, ...] = (),
) -> object:
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,  # type: ignore[arg-type]
            fields={"front": front, "back": back},
            tags=tags,
        ),
    )


def test_scoped_json_exports_note_search_deck_and_subtree(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    parent = _deck(content, user, "Scoped Parent")
    child = content.create_deck(
        user,  # type: ignore[arg-type]
        name="Child",
        preset_id=parent.preset_id,
        parent_id=parent.id,
    )
    content.create_deck(
        user,  # type: ignore[arg-type]
        name="Empty",
        preset_id=parent.preset_id,
        parent_id=parent.id,
    )
    alpha = _create_basic(content, user, parent.id, "Alpha Q", "Alpha A", tags=("alpha",))
    beta = _create_basic(content, user, child.id, "Beta Q", "Beta A", tags=("beta",))

    collection = transfer.export_json(user)  # type: ignore[arg-type]
    assert "scope" not in collection

    single = transfer.export_json(
        user,  # type: ignore[arg-type]
        scope=NotesScope(kind="notes", note_guids=[alpha.note.guid]),  # type: ignore[attr-defined]
    )
    assert single["scope"]["kind"] == "notes"
    assert single["scope"]["note_count"] == 1
    assert single["scope"]["note_guids"] == [alpha.note.guid]  # type: ignore[attr-defined]
    assert [note["guid"] for note in single["notes"]] == [alpha.note.guid]  # type: ignore[attr-defined]
    assert single["notes"][0]["cards"]
    assert "Scoped Parent" in {deck["path"] for deck in single["decks"]}
    assert {note_type["key"] for note_type in single["note_types"]} == {"basic"}

    searched = transfer.export_json(
        user,  # type: ignore[arg-type]
        scope=SearchScope(kind="search", query="tag:alpha"),
    )
    assert [note["guid"] for note in searched["notes"]] == [alpha.note.guid]  # type: ignore[attr-defined]
    assert searched["scope"]["kind"] == "search"
    assert searched["scope"]["query"] == "tag:alpha"

    exact = transfer.export_json(
        user,  # type: ignore[arg-type]
        scope=DeckScope(kind="deck", deck_id=parent.id),
    )
    assert {note["guid"] for note in exact["notes"]} == {alpha.note.guid}  # type: ignore[attr-defined]

    subtree = transfer.export_json(
        user,  # type: ignore[arg-type]
        scope=DeckScope(
            kind="deck",
            deck_id=parent.id,
            include_subdecks=True,
        ),
    )
    assert {note["guid"] for note in subtree["notes"]} == {  # type: ignore[attr-defined]
        alpha.note.guid,  # type: ignore[attr-defined]
        beta.note.guid,  # type: ignore[attr-defined]
    }
    paths = {deck["path"] for deck in subtree["decks"]}
    assert "Scoped Parent::Child" in paths
    assert "Scoped Parent::Empty" in paths
    assert subtree["scope"]["include_subdecks"] is True

    with pytest.raises(ExportScopeError):
        transfer.export_json(
            user,  # type: ignore[arg-type]
            scope=NotesScope(kind="notes", note_guids=["missing-guid"]),
        )
    with pytest.raises(ExportScopeError):
        transfer.export_json(
            user,  # type: ignore[arg-type]
            scope=NotesScope(kind="notes"),
        )
    with pytest.raises(DeckNotFound):
        transfer.export_json(
            user,  # type: ignore[arg-type]
            scope=DeckScope(kind="deck", deck_id=uuid4()),
        )


def test_scoped_csv_search_notes_and_simple_format(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user, "Scoped CSV")
    alpha = _create_basic(content, user, deck.id, "CSV Alpha", "CSV A", tags=("alpha",))
    _create_basic(content, user, deck.id, "CSV Beta", "CSV B", tags=("beta",))

    qa = transfer.export_csv(
        user,  # type: ignore[arg-type]
        scope=SearchScope(kind="search", query="tag:alpha"),
        format="qa",
    )
    assert "#separator:Tab" in qa.splitlines()
    assert "note_guid" in qa
    assert "CSV Alpha" in qa
    assert "CSV Beta" not in qa

    selected = transfer.export_csv(
        user,  # type: ignore[arg-type]
        scope=NotesScope(kind="notes", note_ids=[alpha.note.id]),  # type: ignore[attr-defined]
    )
    assert "CSV Alpha" in selected
    assert "CSV Beta" not in selected

    simple = transfer.export_csv(
        user,  # type: ignore[arg-type]
        scope=NotesScope(kind="notes", note_ids=[alpha.note.id]),  # type: ignore[attr-defined]
        note_type="basic",
        format="simple",
    )
    rows = list(csv.reader(io.StringIO(simple), delimiter="\t"))
    assert rows[0] == ["front", "back", "source"]
    assert rows[1] == ["CSV Alpha", "CSV A", ""]
    assert "note_guid" not in simple

    choice = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="multiple_choice",
            deck_id=deck.id,
            fields={
                "front": "Simple MC",
                "choice_1": "First",
                "choice_2": "Second",
                "correct": "a",
                "explanation": "Because it is first.",
            },
        ),
    )
    mc_simple = transfer.export_csv(
        user,  # type: ignore[arg-type]
        scope=NotesScope(kind="notes", note_ids=[choice.note.id]),  # type: ignore[attr-defined]
        note_type="multiple_choice",
        format="simple",
    )
    mc_rows = list(csv.reader(io.StringIO(mc_simple), delimiter="\t"))
    values = dict(zip(mc_rows[0], mc_rows[1], strict=True))
    assert values["choice_1"] == "First"
    assert values["correct"] == "a"
    assert values["explanation"] == "Because it is first."
    assert "a) First" not in mc_simple

    with pytest.raises(ExportScopeError):
        transfer.export_csv(
            user,  # type: ignore[arg-type]
            scope=NotesScope(kind="notes"),
        )


def test_qa_csv_has_header_block_and_round_trips(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user, "QA Deck")
    note = _create_basic(
        content,
        user,
        deck.id,
        "QA Front",
        "QA Back",
        tags=("qa", "nested::tag"),
    )
    # The export writes the resolved tier letter; an explicit c round-trips.
    content.set_note_importance(user, note.note.id, 3)  # type: ignore[arg-type]
    exported = transfer.export_csv(
        user,  # type: ignore[arg-type]
        deck_id=deck.id,
        note_type="basic",
        format="qa",
    )
    lines = exported.splitlines()
    assert lines[0] == "#separator:Tab"
    assert "#notetype:basic" in lines
    assert f"#deck:{content.deck_paths(user)[deck.id]}" in lines
    assert "#guid column:4" in lines
    assert "#tags column:5" in lines
    assert "#importance column:6" in lines
    assert "#retention column:7" in lines

    header_index = next(
        index for index, line in enumerate(lines) if not line.startswith("#")
    )
    rows = list(csv.reader(lines[header_index:], delimiter="\t"))
    assert rows[0] == [
        "front",
        "back",
        "source",
        "note_guid",
        "tags",
        "importance",
        "retention",
    ]
    assert rows[1][0:2] == ["QA Front", "QA Back"]
    assert rows[1][2] == ""
    assert rows[1][3] == note.note.guid
    assert rows[1][4] == "nested::tag, qa"
    assert rows[1][5] == "c"
    assert rows[1][6] == ""

    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            exported,
            deck.id,
            field_columns=(0, 1),
            guid_column=3,
            tags_column=4,
            importance_column=5,
            retention_column=6,
        ),
    )
    assert report.unchanged == 1

    no_guid = transfer.export_csv(
        user,  # type: ignore[arg-type]
        deck_id=deck.id,
        note_type="basic",
        format="qa",
        include_guid=False,
    )
    no_guid_lines = no_guid.splitlines()
    assert "#guid column" not in "\n".join(no_guid_lines)
    assert "#tags column:4" in no_guid_lines
    assert "#importance column:5" in no_guid_lines
    assert "#retention column:6" in no_guid_lines
    no_guid_header = next(
        index
        for index, line in enumerate(no_guid_lines)
        if not line.startswith("#")
    )
    no_guid_rows = list(
        csv.reader(no_guid_lines[no_guid_header:], delimiter="\t")
    )
    assert no_guid_rows[0] == [
        "front",
        "back",
        "source",
        "tags",
        "importance",
        "retention",
    ]


def test_qa_csv_deck_scope_and_deck_path_import(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    parent = _deck(content, user, "QA Parent")
    child = content.create_deck(
        user,  # type: ignore[arg-type]
        name="Child",
        preset_id=parent.preset_id,
        parent_id=parent.id,
    )
    _create_basic(content, user, parent.id, "Parent question", "Parent answer")
    _create_basic(content, user, child.id, "Child question", "Child answer")

    exported = transfer.export_csv(
        user,  # type: ignore[arg-type]
        scope=DeckScope(
            kind="deck",
            deck_id=parent.id,
            include_subdecks=True,
        ),
        note_type="basic",
        format="qa",
    )
    assert "Parent question" in exported
    assert "Child question" in exported
    assert "#deck:" not in exported

    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "front,back\nDeck path question,Deck path answer\n",
            parent.id,
            deck_path="Imported Parent::Imported Child",
            create_missing_decks=True,
        ),
    )
    assert report.added == 1
    paths = content.deck_paths(user)  # type: ignore[arg-type]
    imported_id = next(
        deck_id
        for deck_id, path in paths.items()
        if path == "Imported Parent::Imported Child"
    )
    imported_notes = content.list_notes(
        user,  # type: ignore[arg-type]
        deck_id=imported_id,
        limit=10,
    ).items
    assert [note.note.fields["front"] for note in imported_notes] == [
        "Deck path question"
    ]


def test_scoped_json_restores_and_merges(
    tmp_path: Path,
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    parent = _deck(content, user, "Scoped Restore")
    child = content.create_deck(
        user,  # type: ignore[arg-type]
        name="Child",
        preset_id=parent.preset_id,
        parent_id=parent.id,
    )
    alpha = _create_basic(content, user, parent.id, "Restore Alpha", "A")
    _create_basic(content, user, child.id, "Restore Beta", "B")
    payload = transfer.export_json(
        user,  # type: ignore[arg-type]
        scope=NotesScope(kind="notes", note_guids=[alpha.note.guid]),  # type: ignore[attr-defined]
    )

    restore_path = tmp_path / "scoped-restore.sqlite"
    restore_url = sqlite_url(restore_path)
    upgrade(restore_url)
    target = create_app_context(database_url=restore_url, environment="test")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        mode, _report, counts = target.transfer_service.import_library_json(
            target_user,
            content=json.dumps(payload),
            mode="restore",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert mode == "restore"
        assert counts["notes"] == 1
        restored = target.content_service.list_notes(target_user).items
        assert [entry.note.guid for entry in restored] == [alpha.note.guid]  # type: ignore[attr-defined]
    finally:
        target.dispose()

    merge_path = tmp_path / "scoped-merge.sqlite"
    merge_url = sqlite_url(merge_path)
    upgrade(merge_url)
    target = create_app_context(database_url=merge_url, environment="test")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        existing_deck = target.content_service.list_decks(target_user)[0]
        target.content_service.create_note(
            target_user,
            CreateNoteCommand(
                note_type_key="basic",
                deck_id=existing_deck.id,
                fields={"front": "Existing", "back": "Note"},
            ),
        )
        mode, report, _counts = target.transfer_service.import_library_json(
            target_user,
            content=json.dumps(payload),
            mode="merge",
            existing_notes="update",
            match_scope="notetype",
            tag_all=(),
            tag_updated=(),
        )
        assert mode == "merge"
        assert report.added == 1
        guids = {
            entry.note.guid
            for entry in target.content_service.list_notes(
                target_user, limit=200
            ).items
        }
        assert alpha.note.guid in guids  # type: ignore[attr-defined]
    finally:
        target.dispose()


def test_transfer_api_scoped_exports(
    client: TestClient,
    content: ContentService,
    user: object,
) -> None:
    deck = _deck(content, user, "Scoped API")
    note = _create_basic(content, user, deck.id, "API Scoped", "A", tags=("alpha",))

    scoped = client.post(
        "/v1/export/json",
        json={
            "scope": {
                "kind": "notes",
                "note_guids": [note.note.guid],  # type: ignore[attr-defined]
            }
        },
    )
    assert scoped.status_code == 200, scoped.text
    assert scoped.json()["scope"]["note_count"] == 1
    assert scoped.json()["notes"][0]["guid"] == note.note.guid  # type: ignore[attr-defined]

    simple = client.post(
        "/v1/export/csv",
        json={
            "scope": {"kind": "search", "query": "tag:alpha"},
            "format": "simple",
        },
    )
    assert simple.status_code == 200, simple.text
    assert simple.text.splitlines()[0] == "front\tback\tsource"
    assert "note_guid" not in simple.text

    unknown = client.post(
        "/v1/export/json",
        json={"scope": {"kind": "notes", "note_guids": ["missing"]}},
    )
    assert unknown.status_code == 422
    assert unknown.json()["error"]["code"] == "invalid_export_scope"

    csv_deck = client.post(
        "/v1/export/csv",
        json={"scope": {"kind": "deck", "deck_id": str(deck.id)}, "format": "qa"},
    )
    assert csv_deck.status_code == 200, csv_deck.text
    assert "API Scoped" in csv_deck.text

    csv_collection = client.post(
        "/v1/export/csv",
        json={"scope": {"kind": "collection"}, "format": "qa"},
    )
    assert csv_collection.status_code == 200, csv_collection.text
    assert "API Scoped" in csv_collection.text

    collection = client.post(
        "/v1/export/json",
        json={"scope": {"kind": "collection"}},
    )
    assert collection.status_code == 200
    assert "scope" not in collection.json()


# -- Slice 1: shared positional CSV engine -----------------------------------


def test_csv_mixed_note_types_share_positional_mapping(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "note_type,front,back\n"
            "basic,Mixed question,Mixed answer\n"
            "cloze,{{c1::Cloze question}},extra\n",
            deck.id,
            notetype_column=0,
            field_columns=(1, 2),
            has_header=True,
        ),
    )
    assert (report.added, report.errors) == (2, ())
    notes = _notes(content, user, deck.id)
    by_type = {note.note.note_type_key: note for note in notes}
    assert set(by_type) == {"basic", "cloze"}
    assert by_type["basic"].note.fields["front"] == "Mixed question"
    assert by_type["cloze"].note.fields["text"] == "{{c1::Cloze question}}"
    assert by_type["cloze"].note.fields["back_extra"] == "extra"


def test_archive_note_type_matches_a_definition_compatible_imported_copy(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    existing = content.create_note_type(
        user,  # type: ignore[arg-type]
        "Merge Target (imported)",
        "basic",
    )
    document = transfer.export_note_type(user, existing.id)  # type: ignore[arg-type]
    data = document.note_type.model_dump()
    data["key"] = "merge_source"
    data["name"] = "Merge Target"
    mapping, v1_by_source, existing_keys, warnings = _convert_note_types(
        {"note_types": [data]},
        content.list_note_types(user),  # type: ignore[arg-type]
    )
    assert mapping == {"merge_source": existing.key}
    assert v1_by_source["merge_source"]["key"] == existing.key
    assert existing.key in existing_keys
    assert any("matched the existing" in warning for warning in warnings)


def test_csv_unknown_note_type_is_a_row_error_and_valid_rows_import(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "note_type,front,back\n"
            "basic,Valid question,Valid answer\n"
            "missing_type,Bad question,Bad answer\n",
            deck.id,
            notetype_column=0,
            field_columns=(1, 2),
            has_header=True,
        ),
    )
    assert report.added == 1
    assert report.errors_total == 1
    failed = [detail for detail in report.details if detail.action == "failed"]
    assert len(failed) == 1
    assert failed[0].code == "note_type_not_found"
    assert "missing_type" in (failed[0].message or "")
    assert [
        note.note.fields["front"] for note in _notes(content, user, deck.id)
    ] == ["Valid question"]


def test_csv_note_type_cell_accepts_a_display_name(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "note_type,front,back\nBasic,Name question,Name answer\n",
            deck.id,
            notetype_column=0,
            field_columns=(1, 2),
            has_header=True,
        ),
    )
    assert (report.added, report.errors) == (1, ())
    notes = _notes(content, user, deck.id)
    assert [note.note.fields["front"] for note in notes] == ["Name question"]
    assert notes[0].note.note_type_key == "basic"


def test_csv_note_type_cell_matches_an_imported_copy(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    existing = content.create_note_type(
        user,  # type: ignore[arg-type]
        "Suffix Target (imported)",
        "basic",
    )
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "note_type,front,back\nSuffix Target,Suffix question,Suffix answer\n",
            deck.id,
            notetype_column=0,
            field_columns=(1, 2),
            has_header=True,
        ),
    )
    assert (report.added, report.errors) == (1, ())
    notes = _notes(content, user, deck.id)
    assert [note.note.fields["front"] for note in notes] == ["Suffix question"]
    assert notes[0].note.note_type_key == existing.key


def test_csv_note_type_cell_matches_a_generated_key_base(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    existing = content.create_note_type(
        user,  # type: ignore[arg-type]
        "Legacy Basic",
        "basic",
    )
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "note_type,front,back\n"
            "legacy_basic_deadbeef,Legacy question,Legacy answer\n",
            deck.id,
            notetype_column=0,
            field_columns=(1, 2),
            has_header=True,
        ),
    )
    assert (report.added, report.errors) == (1, ())
    notes = _notes(content, user, deck.id)
    assert [note.note.fields["front"] for note in notes] == ["Legacy question"]
    assert notes[0].note.note_type_key == existing.key


def test_csv_resolves_note_type_and_deck_per_row(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user, "Default")
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "deck,front,back\n"
            "Row Deck A,Question A,Answer A\n"
            "Row Deck B::Child,Question B,Answer B\n",
            deck.id,
            deck_column=0,
            field_columns=(1, 2),
            has_header=True,
        ),
    )
    assert (report.added, report.errors) == (2, ())
    paths = content.deck_paths(user)  # type: ignore[arg-type]
    by_path = {path: deck_id for deck_id, path in paths.items()}
    assert "Row Deck A" in by_path
    assert "Row Deck B::Child" in by_path
    first = _notes(content, user, by_path["Row Deck A"])
    second = _notes(content, user, by_path["Row Deck B::Child"])
    assert [note.note.fields["front"] for note in first] == ["Question A"]
    assert [note.note.fields["front"] for note in second] == ["Question B"]
    # The default deck is untouched when every row names a deck.
    assert _notes(content, user, deck.id) == ()


def test_csv_guid_updates_a_definition_compatible_note_under_its_type(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    existing = content.create_note_type(
        user,  # type: ignore[arg-type]
        "Cross Target",
        "basic",
    )
    created = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key=existing.key,
            deck_id=deck.id,
            fields={"front": "Old front", "back": "Old back"},
        ),
    )
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            f"guid,front,back\n{created.note.guid},Updated front,Updated back\n",
            deck.id,
            guid_column=0,
            field_columns=(1, 2),
            has_header=True,
        ),
    )
    assert (report.updated, report.errors_total) == (1, 0)
    refreshed = content.get_note(user, created.note.id)  # type: ignore[arg-type]
    assert refreshed.note.note_type_key == existing.key
    assert refreshed.note.fields["front"] == "Updated front"


def test_csv_duplicate_mode_skips_an_existing_guid(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    guid = str(uuid4())
    base = f"guid,front,back\n{guid},Duplicate front,Answer\n"
    assert transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(base, deck.id, guid_column=0, field_columns=(1, 2)),
    ).added == 1
    duplicate = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            base,
            deck.id,
            guid_column=0,
            field_columns=(1, 2),
            existing_notes="duplicate",
        ),
    )
    assert (duplicate.added, duplicate.ignored) == (0, 1)
    assert duplicate.details[0].action == "skipped"
    assert duplicate.details[0].code == "duplicate_guid"
    assert len(_notes(content, user, deck.id)) == 1


def test_csv_preserve_aliases_the_ignore_mode(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    base = "front,back\nPreserved,First\n"
    assert transfer.import_csv(
        user, _csv(base, deck.id)  # type: ignore[arg-type]
    ).added == 1
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(base, deck.id, existing_notes="preserve"),
    )
    assert (report.added, report.ignored) == (0, 1)
    assert _notes(content, user, deck.id)[0].note.fields["back"] == "First"


def test_csv_tag_list_supports_commas_and_quotes(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    tags = format_tag_list(("high yield, boards", 'say "hi"'))
    output = io.StringIO()
    writer = csv.writer(output, delimiter="\t", lineterminator="\n")
    writer.writerow(["front", "back", "tags"])
    writer.writerow(["Q", "A", tags])
    transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            output.getvalue(),
            deck.id,
            tags_column=2,
        ),
    )
    assert set(_notes(content, user, deck.id)[0].tags) == {
        "high yield, boards",
        'say "hi"',
    }


def test_csv_single_transaction_cancel_rolls_back_every_row(
    content: ContentService,
    user: object,
) -> None:
    from fsrs_cards_api.modules.import_export.notes import (
        IncomingNote,
        NoteImportOptions,
        import_notes,
    )

    deck = _deck(content, user)
    items = [
        IncomingNote(
            fields={"front": f"Cancel {index}", "back": "answer"},
            row=index + 2,
        )
        for index in range(3)
    ]
    calls = {"count": 0}

    def should_cancel() -> bool:
        calls["count"] += 1
        return calls["count"] > 1

    report = import_notes(
        content,
        user,  # type: ignore[arg-type]
        NoteImportOptions(
            note_type_key="basic",
            deck_id=deck.id,  # type: ignore[arg-type]
            single_transaction=True,
        ),
        items,
        should_cancel=should_cancel,
    )
    assert report.cancelled is True
    assert report.added == 0
    assert report.details == ()
    assert _notes(content, user, deck.id) == ()


def test_csv_progress_and_cancel_aliases(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    from fsrs_cards_api.modules.import_export.errors import (
        ImportProgressNotFound,
    )

    deck = _deck(content, user)
    progress_id = "csvprogress001"
    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv("front,back\nProgress,Answer\n", deck.id),
        progress_id=progress_id,
    )
    assert report.added == 1
    snapshot = transfer.csv_progress(user, progress_id)  # type: ignore[arg-type]
    assert snapshot.done is True
    assert snapshot.phase == "done"
    cancelled = transfer.cancel_csv_import(
        user, progress_id  # type: ignore[arg-type]
    )
    assert cancelled.done is True
    with pytest.raises(ImportProgressNotFound):
        transfer.csv_progress(user, "unknownprogress1")  # type: ignore[arg-type]


# -- Slice 2: unified inspect and import reports -----------------------------


def _fszc_v2_bytes() -> bytes:
    note_type = {
        "format": "fsrs-cards-note-type",
        "format_version": 1,
        "note_type": {
            "name": "Uworld",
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
    manifest = {
        "format": "fsrs-cards-container",
        "format_version": 2,
        "qbank_id": "uworld_step1",
        "year": "2026",
        "note_type": "note_type.json",
        "record_count": 1,
        "media": [],
    }
    record = {
        "guid": "0193a7c2-7d4e-7b21-9a10-4f8c2d6e1b33",
        "fields": {
            "front": "Question",
            "choice_1": "a) one",
            "choice_2": "b) two",
            "correct": "(a)",
            "question_id": "uw-1",
        },
        "tags": [],
    }
    import zipfile

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest))
        archive.writestr("note_type.json", json.dumps(note_type))
        archive.writestr("records/0001.json", json.dumps(record))
    return buffer.getvalue()


def _export_bytes(bundle) -> bytes:
    try:
        return bundle.fileobj.read()
    finally:
        bundle.close()


def test_inspect_file_dispatches_each_format(
    client: TestClient,
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    response = client.post(
        "/v1/import/inspect/file",
        files={"file": ("notes.csv", b"front,back\nQ,A\n", "text/csv")},
    )
    assert response.status_code == 200, response.text
    assert response.json()["format"] == "csv"

    archive = _export_bytes(
        transfer.export_fsz(
            user, mode="full", include_media=True  # type: ignore[arg-type]
        )
    )
    response = client.post(
        "/v1/import/inspect/file",
        files={"file": ("library.fsz", archive, "application/zip")},
    )
    assert response.status_code == 200, response.text
    assert response.json()["format"] == "fsz"

    deck_archive = _export_bytes(
        transfer.export_fszd(
            user,  # type: ignore[arg-type]
            scope=DeckScope(kind="deck", deck_id=deck.id),
            mode="full",
            include_media=True,
        )
    )
    response = client.post(
        "/v1/import/inspect/file",
        files={"file": ("deck.fszd", deck_archive, "application/zip")},
    )
    assert response.status_code == 200, response.text
    assert response.json()["format"] == "fszd"

    response = client.post(
        "/v1/import/inspect/file",
        files={"file": ("uworld.fszc", _fszc_v2_bytes(), "application/zip")},
    )
    assert response.status_code == 200, response.text
    assert response.json()["format"] == "fszc"

    document = json.dumps(transfer.export_json(user)).encode("utf-8")  # type: ignore[arg-type]
    response = client.post(
        "/v1/import/inspect/file",
        files={"file": ("library.json", document, "application/json")},
    )
    assert response.status_code == 200, response.text
    assert response.json()["format"] == "library-json"


def test_inspect_file_warns_when_the_extension_mismatches(
    client: TestClient,
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    _deck(content, user)
    archive = _export_bytes(
        transfer.export_fsz(
            user, mode="full", include_media=True  # type: ignore[arg-type]
        )
    )
    response = client.post(
        "/v1/import/inspect/file",
        files={"file": ("library.csv", archive, "text/csv")},
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["format"] == "fsz"
    assert any("does not match" in item for item in payload["warnings"])


def test_import_report_exposes_groups_and_the_full_log(
    client: TestClient,
) -> None:
    deck_id = client.get("/v1/decks").json()[0]["deck_id"]
    rows = "\n".join(f"Question {index}\tAnswer {index}" for index in range(250))
    response = client.post(
        "/v1/import/csv",
        json={
            "content": f"front\tback\n{rows}\n",
            "note_type": "basic",
            "deck_id": deck_id,
            "field_columns": [0, 1],
            "existing_notes": "update",
            "match_scope": "notetype",
            "default_importance": "c",
            "single_transaction": True,
        },
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    report_id = payload["report_id"]
    assert report_id
    assert payload["groups"]["new"]["count"] == 250
    assert len(payload["groups"]["new"]["details"]) == 200
    assert len(payload["groups"]["new"]["note_ids"]) == 200
    assert payload["groups"]["new"]["note_ids_total"] == 250

    report = client.get(f"/v1/import/reports/{report_id}")
    assert report.status_code == 200, report.text
    assert report.json()["groups"]["new"]["count"] == 250

    log = client.get(f"/v1/import/reports/{report_id}/log.csv")
    assert log.status_code == 200, log.text
    lines = log.text.splitlines()
    assert len(lines) == 251
    assert lines[0].startswith("row,action,note_id")

    missing = client.get("/v1/import/reports/" + "0" * 32)
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "not_found"


# -- Slice 3: notes and cards table export -----------------------------------


def _header_row(content: str) -> str:
    for line in content.splitlines():
        if line and not line.startswith("#"):
            return line
    raise AssertionError("no visible header row")


def test_notes_table_single_type_writes_real_field_names(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    _create_basic(content, user, deck.id, "Front 1", "Back 1")
    result = transfer.export_notes_table(
        user,  # type: ignore[arg-type]
        scope=CollectionScope(kind="collection"),
    )
    lines = result.content.splitlines()
    assert lines[0] == "#separator:Tab"
    assert "#html:true" in lines
    assert "#tags column:4" in lines
    assert "#guid column:5" in lines
    assert "#importance column:6" in lines
    assert "#retention column:7" in lines
    assert _header_row(result.content) == (
        "front\tback\tsource\ttags\tguid\timportance\tretention"
    )
    assert (result.rows, result.columns) == (1, 7)
    assert "Front 1\tBack 1" in result.content


def test_notes_table_mixed_types_use_field_labels_and_force_note_type(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    _create_basic(content, user, deck.id, "Basic front", "Back")
    transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "text,back_extra\n{{c1::Cloze front}},extra\n",
            deck.id,
            note_type="cloze",
            field_columns=(0, 1),
            has_header=True,
        ),
    )
    result = transfer.export_notes_table(
        user,  # type: ignore[arg-type]
        scope=CollectionScope(kind="collection"),
    )
    header = _header_row(result.content).split("\t")
    assert header[:2] == ["Field 1", "Field 2"]
    assert "note_type" in header
    assert "#notetype column:" in result.content
    assert result.rows == 2
    assert "Basic" in result.content and "Cloze" in result.content


def test_notes_table_options_and_deck_scope(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user, "Export Deck")
    other = _deck(content, user, "Other Deck")
    _create_basic(content, user, deck.id, "Included", "Answer")
    _create_basic(content, user, other.id, "Excluded", "Answer")
    result = transfer.export_notes_table(
        user,  # type: ignore[arg-type]
        scope=DeckScope(kind="deck", deck_id=deck.id),
        include_deck=True,
        include_note_type=True,
        include_tags=False,
        include_guid=False,
        include_importance=False,
        include_retention=False,
    )
    header = _header_row(result.content)
    assert header == "front\tback\tsource\tnote_type\tdeck"
    assert "Included" in result.content
    assert "Excluded" not in result.content
    assert "#deck:Export Deck" in result.content
    assert "#notetype:Basic" in result.content


def test_notes_table_html_off_strips_markup(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    _create_basic(content, user, deck.id, "<b>Bold</b> front", "<i>Answer</i>")
    result = transfer.export_notes_table(
        user,  # type: ignore[arg-type]
        scope=CollectionScope(kind="collection"),
        html=False,
    )
    assert "#html:false" in result.content
    assert "Bold front" in result.content
    assert "<b>" not in result.content
    assert "<i>" not in result.content


def test_notes_table_empty_scope_keeps_the_header(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    _deck(content, user)
    result = transfer.export_notes_table(
        user,  # type: ignore[arg-type]
        scope=SearchScope(kind="search", query="no-such-note-anywhere"),
    )
    assert result.rows == 0
    assert result.columns == 4
    assert _header_row(result.content) == (
        "tags\tguid\timportance\tretention"
    )


def test_notes_table_multiple_choice_write_authoring_prefixes(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "front,choice_1,choice_2,correct\n"
            "Capital?,a. Paris,b. Rome,(a)\n",
            deck.id,
            note_type="multiple_choice",
            field_columns=(0, 1, 2, None, None, None, None, 3, None),
            has_header=True,
        ),
    )
    result = transfer.export_notes_table(
        user,  # type: ignore[arg-type]
        scope=CollectionScope(kind="collection"),
    )
    assert "a) Paris" in result.content
    assert "b) Rome" in result.content
    assert "(a)" in result.content


def test_cards_table_renders_each_active_card(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = _deck(content, user)
    _create_basic(content, user, deck.id, "Question text", "Answer text")
    transfer.import_csv(
        user,  # type: ignore[arg-type]
        _csv(
            "text,back_extra\n{{c1::Hidden}} visible,extra\n",
            deck.id,
            note_type="cloze",
            field_columns=(0, 1),
            has_header=True,
        ),
    )
    result = transfer.export_cards_table(
        user,  # type: ignore[arg-type]
        scope=CollectionScope(kind="collection"),
    )
    lines = result.content.splitlines()
    assert lines[0] == "Question\tAnswer"
    assert result.rows >= 2
    assert result.columns == 2
    rows = [
        tuple(line.split("\t", 1))
        for line in lines[1:]
        if "\t" in line
    ]
    assert ("Question text", "Answer text") in rows
    # The cloze question hides the answer; the answer reveals it.
    cloze_questions = [
        question for question, _answer in rows
        if "Hidden" not in question and "visible" in question
    ]
    assert cloze_questions
    assert any("Hidden" in answer for _question, answer in rows)


def test_notes_table_round_trips_through_the_csv_parser(
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    from fsrs_cards_api.modules.import_export.csv_parse import parse_csv

    deck = _deck(content, user)
    _create_basic(content, user, deck.id, "Round trip", "Answer")
    result = transfer.export_notes_table(
        user,  # type: ignore[arg-type]
        scope=CollectionScope(kind="collection"),
    )
    parsed = parse_csv(
        result.content, delimiter=None, has_header=None
    )
    assert parsed.has_header is True
    assert parsed.labels[:2] == ("front", "back")
    assert parsed.data_row_count == 1
    assert parsed.header is not None
    assert parsed.header.guid_column == 4
