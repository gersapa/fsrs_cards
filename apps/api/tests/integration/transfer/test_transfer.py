"""Native JSON round-trip, CSV mapping, and API behavior."""

from __future__ import annotations

import copy
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from fsrs_cards_api.composition import AppContext, create_app_context
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.csv import CsvImportCommand
from fsrs_cards_api.modules.import_export.errors import (
    ImportValidationError,
    LibraryNotEmpty,
    UnsupportedFormatVersion,
    UnsupportedLibrarySchema,
)
from fsrs_cards_api.modules.import_export.service import TransferService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService
from tests.support import sqlite_url, upgrade


def _seed_source(
    content: ContentService,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
    user: object,
) -> dict[str, object]:
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    deck = content.create_deck(
        user,  # type: ignore[arg-type]
        name="Biology",
        preset_id=preset_id,
    )
    basic = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Cell?", "back": "Mitochondria"},
            tags=("bio",),
            priority=4,
        ),
    )
    cloze = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="cloze",
            deck_id=deck.id,
            fields={"text": "{{c1::ATP}} is energy"},
        ),
    )
    state = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(deck_ids=(deck.id,)),
            settings=SessionSettings(randomization_mode="off"),
            seed=3,
        ),
    )
    item = state.next_item
    assert item is not None
    reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
        ),
    )
    content.create_group(
        user,  # type: ignore[arg-type]
        name="Snapshot",
        kind="snapshot",
        filter_json={"schema_version": 1},
    )
    group = content.list_groups(user)[0]  # type: ignore[arg-type]
    content.set_group_members(
        user,  # type: ignore[arg-type]
        group.id,
        [basic.cards[0].card.id],
    )
    content.create_weight_profile(
        user,  # type: ignore[arg-type]
        name="Weights",
        weights={deck.id: 750},
    )
    content.set_card_priority(user, basic.cards[0].card.id, 5)  # type: ignore[arg-type]
    return {
        "deck": deck,
        "basic": basic,
        "cloze": cloze,
    }


def _fresh_context(tmp_path: Path, name: str) -> AppContext:
    path = tmp_path / name
    url = sqlite_url(path)
    upgrade(url)
    return create_app_context(database_url=url, environment="test")


def test_json_round_trip_into_a_fresh_library(
    tmp_path: Path,
    context: AppContext,
    content: ContentService,
    user: object,
    transfer: TransferService,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    seeded = _seed_source(content, sessions, reviews, user)
    payload = transfer.export_json(user)  # type: ignore[arg-type]
    assert payload["format_version"] == 1
    assert payload["library_schema_version"] == 8
    assert len(payload["notes"]) == 2

    target = _fresh_context(tmp_path, "target.sqlite")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        counts = target.transfer_service.import_json(target_user, payload)
        assert counts["notes"] == 2
        assert counts["cards"] == 2

        notes = target.content_service.list_notes(target_user).items
        assert len(notes) == 2
        imported = next(
            note for note in notes if note.note.note_type_key == "basic"
        )
        assert imported.note.fields["front"] == "Cell?"
        assert imported.tags == ("bio",)
        assert imported.cards[0].priority == 5

        with target.uow_factory() as uow:
            card = uow.cards.get(target_user, imported.cards[0].card.id)
            assert card is not None
            assert card.state.value == 1  # LEARNING after the GOOD review
            assert card.reps == 1
        history = target.review_service.history(
            target_user,
            imported.cards[0].card.id,
        )
        assert len(history) == 1

        assert len(target.content_service.list_decks(target_user)) == 2
        assert len(target.content_service.list_presets(target_user)) == 1
        assert len(target.content_service.list_groups(target_user)) == 1
        imported_group = target.content_service.list_groups(target_user)[0]
        assert (
            target.content_service.get_group(target_user, imported_group.id).member_card_ids
            == (imported.cards[0].card.id,)
        )
        profiles = target.content_service.list_weight_profiles(target_user)
        assert profiles[0].weights == {seeded["deck"].id: 750}
        assert len(target.review_service.stats_summary(target_user).kind_breakdown) == 1
        assert len(target.session_service.list_sessions(target_user)) == 1
        assert (
            target.content_service.get_settings(target_user).timezone
            == content.get_settings(user).timezone  # type: ignore[arg-type]
        )
    finally:
        target.dispose()


def test_json_import_reconciles_a_legacy_multiple_choice_payload(
    tmp_path: Path,
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    deck = content.list_decks(user)[0]  # type: ignore[arg-type]
    content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="multiple_choice",
            deck_id=deck.id,
            fields={
                "front": "Pick one",
                "choice_1": "A",
                "choice_2": "B",
                "correct": "a",
            },
        ),
    )
    payload = transfer.export_json(user)  # type: ignore[arg-type]
    for item in payload["notes"]:
        if item["note_type"] == "multiple_choice":
            item["fields"] = {"prompt": "Pick one"}

    target = _fresh_context(tmp_path, "legacy-mc.sqlite")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        target.transfer_service.import_json(target_user, payload)
        imported = next(
            note
            for note in target.content_service.list_notes(target_user).items
            if note.note.note_type_key == "multiple_choice"
        )
        assert imported.note.fields["front"] == "Pick one"
        assert imported.note.fields["choice_1"] == "A"
        assert imported.note.fields["choice_2"] == "B"
        assert imported.note.fields["correct"] == "a"
        assert [option.text for option in imported.options] == ["A", "B"]
    finally:
        target.dispose()


def test_json_import_rejections(
    tmp_path: Path,
    content: ContentService,
    user: object,
    transfer: TransferService,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    _seed_source(content, sessions, reviews, user)
    payload = transfer.export_json(user)  # type: ignore[arg-type]
    with pytest.raises(LibraryNotEmpty):
        transfer.import_json(user, payload)  # type: ignore[arg-type]
    bad_version = dict(payload)
    bad_version["format_version"] = 99
    target = _fresh_context(tmp_path, "reject.sqlite")
    try:
        target_user = target.local_profile_id()
        target.content_service.ensure_defaults(target_user)
        with pytest.raises(UnsupportedFormatVersion):
            target.transfer_service.import_json(target_user, bad_version)
        newer_schema = copy.deepcopy(payload)
        newer_schema["library_schema_version"] = 9
        with pytest.raises(UnsupportedLibrarySchema):
            target.transfer_service.import_json(target_user, newer_schema)
        broken = copy.deepcopy(payload)
        broken["cards"][0]["state"] = 0
        broken["cards"][0]["stability"] = 1.0
        with pytest.raises(ImportValidationError):
            target.transfer_service.import_json(target_user, broken)
        assert target.content_service.list_notes(target_user).items == ()
    finally:
        target.dispose()


def test_csv_export_and_import(
    context: AppContext,
    content: ContentService,
    user: object,
    transfer: TransferService,
) -> None:
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    deck = content.create_deck(
        user,  # type: ignore[arg-type]
        name="CSV deck",
        preset_id=preset_id,
    )
    content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": "Q1", "back": "A1"},
            tags=("tag1",),
            priority=2,
        ),
    )
    exported = transfer.export_csv(user, deck_id=deck.id)  # type: ignore[arg-type]
    assert "note_id" in exported.splitlines()[0]
    assert "Q1" in exported
    tsv = transfer.export_csv(user, deck_id=deck.id, delimiter="\t")  # type: ignore[arg-type]
    assert "\t" in tsv.splitlines()[0]

    report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        CsvImportCommand(
            content="Front,Back,Tags,Priority\nQ2,A2,newtag;two,5\nQ3,A3,,3\n",
            note_type="basic",
            deck_id=deck.id,
            field_mapping={"front": "Front", "back": "Back"},
            tags_column="Tags",
            priority_column="Priority",
        ),
    )
    assert report.imported == 2
    assert report.errors == ()
    notes = content.list_notes(user, deck_id=deck.id).items  # type: ignore[arg-type]
    assert {note.note.fields["front"] for note in notes} == {"Q1", "Q2", "Q3"}
    added = next(note for note in notes if note.note.fields["front"] == "Q2")
    assert added.tags == ("newtag", "two")
    assert added.cards[0].priority == 5

    path_report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        CsvImportCommand(
            content=(
                "Front,Back,Tags\n"
                "Q5,A5,Medicine::Cardiology;topic::leaf\n"
            ),
            note_type="basic",
            deck_id=deck.id,
            field_mapping={"front": "Front", "back": "Back"},
            tags_column="Tags",
        ),
    )
    assert path_report.imported == 1
    path_note = next(
        note
        for note in content.list_notes(user, deck_id=deck.id).items  # type: ignore[arg-type]
        if note.note.fields["front"] == "Q5"
    )
    assert path_note.tags == ("medicine::cardiology", "topic::leaf")

    error_report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        CsvImportCommand(
            content="Front,Back\nQ4,\n",
            note_type="basic",
            deck_id=deck.id,
            field_mapping={"front": "Front", "back": "Back"},
        ),
    )
    assert error_report.imported == 0
    assert len(error_report.errors) == 1

    malformed_report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        CsvImportCommand(
            content=(
                "Front,Back,Tags\n"
                "Good,Answer,tag\n"
                "A phenotypically male 46,XY child,Answer,tag2\n"
            ),
            note_type="basic",
            deck_id=deck.id,
            field_mapping={"front": "Front", "back": "Back"},
            tags_column="Tags",
        ),
    )
    assert malformed_report.imported == 1
    assert len(malformed_report.errors) == 1
    assert "column count" in malformed_report.errors[0].message

    mc_report = transfer.import_csv(
        user,  # type: ignore[arg-type]
        CsvImportCommand(
            content="Front,Choice1,Choice2,Correct\nPick one,a. yes,b. no,(a)\n",
            note_type="multiple_choice",
            deck_id=deck.id,
            field_mapping={
                "front": "Front",
                "choice_1": "Choice1",
                "choice_2": "Choice2",
                "correct": "Correct",
            },
        ),
    )
    assert mc_report.imported == 1
    mc_export = transfer.export_csv(user, deck_id=deck.id)  # type: ignore[arg-type]
    mc_row = next(
        line for line in mc_export.splitlines() if "Pick one" in line
    )
    assert "a. yes" in mc_row
    assert "b. no" in mc_row
    assert "(a)" in mc_row

    bad_prefix = transfer.import_csv(
        user,  # type: ignore[arg-type]
        CsvImportCommand(
            content="Front,Choice1,Choice2,Correct\nPick one,c. yes,b. no,(a)\n",
            note_type="multiple_choice",
            deck_id=deck.id,
            field_mapping={
                "front": "Front",
                "choice_1": "Choice1",
                "choice_2": "Choice2",
                "correct": "Correct",
            },
        ),
    )
    assert bad_prefix.imported == 0
    assert "letter 'a'" in bad_prefix.errors[0].message

    two_correct = transfer.import_csv(
        user,  # type: ignore[arg-type]
        CsvImportCommand(
            content="Front,Choice1,Choice2,Correct\nPick one,a. yes,b. no,(a)(b)\n",
            note_type="multiple_choice",
            deck_id=deck.id,
            field_mapping={
                "front": "Front",
                "choice_1": "Choice1",
                "choice_2": "Choice2",
                "correct": "Correct",
            },
        ),
    )
    assert two_correct.imported == 0
    assert "exactly one" in two_correct.errors[0].message


def test_transfer_api_export_and_csv_import(
    client: TestClient,
    content: ContentService,
    user: object,
) -> None:
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    deck = content.create_deck(
        user,  # type: ignore[arg-type]
        name="API transfer",
        preset_id=preset_id,
    )
    exported = client.get("/v1/export/json")
    assert exported.status_code == 200
    assert exported.json()["format_version"] == 1

    csv_export = client.get(f"/v1/export/csv?deck_id={deck.id}")
    assert csv_export.status_code == 200
    assert "note_id" in csv_export.text

    imported = client.post(
        "/v1/import/csv",
        json={
            "content": "Front,Back\nHTTP,Q\n",
            "note_type": "basic",
            "deck_id": str(deck.id),
            "field_mapping": {"front": "Front", "back": "Back"},
        },
    )
    assert imported.status_code == 200, imported.text
    assert imported.json()["imported"] == 1

    rejected = client.post(
        "/v1/import/json",
        json={"payload": exported.json()},
    )
    assert rejected.status_code == 409
    assert rejected.json()["error"]["code"] == "library_not_empty"
