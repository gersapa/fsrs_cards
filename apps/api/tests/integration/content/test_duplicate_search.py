"""In-collection duplicate search by note type and field."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId
from sqlalchemy import select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs
from fsrs_cards_api.modules.content.models import CreateNoteCommand, NoteView
from fsrs_cards_api.modules.content.service import ContentService


def _basic_type_id(content: ContentService, user: UserId) -> str:
    return str(content.get_note_type_by_key(user, "basic").id)


def _create(
    content: ContentService,
    user: UserId,
    *,
    front: str,
    back: str = "A",
) -> NoteView:
    return content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=content.list_decks(user)[0].id,
            fields={"front": front, "back": back},
            tags=(),
        ),
    )


def _insert_reviews(
    context: AppContext,
    user: UserId,
    note: NoteView,
    ratings: tuple[int, ...],
    start_day: date,
) -> None:
    """Seed review logs for the note's first card (test-only direct insert)."""
    card_id = note.cards[0].card.id
    with context.session_factory() as session:
        preset_id = session.execute(
            select(cards.c.preset_id).where(
                cards.c.user_id == user,
                cards.c.card_id == card_id,
            )
        ).scalar_one()
        rows = []
        for index, rating in enumerate(ratings):
            day = start_day + timedelta(days=index)
            review_time = datetime(
                day.year,
                day.month,
                day.day,
                12,
                tzinfo=UTC,
            )
            rows.append(
                {
                    "log_id": uuid4(),
                    "user_id": user,
                    "card_id": card_id,
                    "preset_id": preset_id,
                    "preset_version": 1,
                    "sequence": index + 1,
                    "parameters_hash": "0" * 64,
                    "rating": rating,
                    "review_time": review_time,
                    "study_day": day,
                    "timezone": "UTC",
                    "day_start_hour": 0,
                    "utc_offset_minutes": 0,
                    "elapsed_study_days": index + 1,
                    "elapsed_engine_days": index + 1,
                    "effective_desired_retention": 0.9,
                    "retention_source": "preset",
                    "state_before": 2,
                    "step_before": None,
                    "stability_before": 1.0,
                    "difficulty_before": 5.0,
                    "state_after": 2,
                    "step_after": None,
                    "stability_after": 1.0,
                    "difficulty_after": 5.0,
                    "scheduled_interval_days": 10,
                    "scheduled_interval_seconds": 864000,
                    "duration_ms": 1000,
                    "created_at": review_time,
                }
            )
        session.execute(review_logs.insert(), rows)
        session.commit()


def _scan(
    client: TestClient,
    note_type_id: str,
    *,
    field: str = "front",
    limit: int = 50,
    member_limit: int = 10,
):
    return client.get(
        "/v1/browser/duplicates",
        params={
            "note_type_id": note_type_id,
            "field": field,
            "limit": limit,
            "member_limit": member_limit,
        },
    )


def test_groups_duplicates_and_ignores_unique_notes(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    first = _create(content, user, front=" Capital of France? ")
    second = _create(content, user, front="capital of FRANCE?")
    _create(content, user, front="Capital of Italy?")

    response = _scan(client, _basic_type_id(content, user))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["scanned"] == 3
    assert body["group_count"] == 1
    assert body["duplicate_note_count"] == 1
    assert body["truncated"] is False
    group = body["groups"][0]
    assert group["value"] == "capital of france?"
    assert group["note_count"] == 2
    assert [note["note_id"] for note in group["notes"]] == [
        str(first.note.id),
        str(second.note.id),
    ]
    # Oldest first is the keeper; previews carry the first field.
    assert group["notes"][0]["preview"] == "Capital of France?"
    assert group["notes"][0]["card_count"] == 1


def test_deleted_notes_are_excluded(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    _create(content, user, front="same")
    second = _create(content, user, front="same")
    content.delete_note(user, second.note.id)

    response = _scan(client, _basic_type_id(content, user))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["scanned"] == 1
    assert body["group_count"] == 0
    assert body["groups"] == []


def test_suspended_card_notes_stay_in_the_scan(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    _create(content, user, front="same")
    second = _create(content, user, front="same")
    content.suspend_card(user, second.cards[0].card.id)

    response = _scan(client, _basic_type_id(content, user))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["group_count"] == 1
    assert body["groups"][0]["note_count"] == 2


def test_group_cap_reports_the_true_totals(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    for name in ("alpha", "beta", "gamma"):
        _create(content, user, front=name)
        _create(content, user, front=name.upper())

    response = _scan(client, _basic_type_id(content, user), limit=1)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["group_count"] == 3
    assert body["duplicate_note_count"] == 3
    assert body["truncated"] is True
    assert len(body["groups"]) == 1


def test_member_cap_keeps_the_keeper_and_reports_totals(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    for _index in range(4):
        _create(content, user, front="same")

    response = _scan(client, _basic_type_id(content, user), member_limit=2)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["truncated"] is True
    assert body["group_count"] == 1
    assert body["duplicate_note_count"] == 3
    assert body["groups"][0]["note_count"] == 4
    assert len(body["groups"][0]["notes"]) == 2


def test_scan_reports_reps_recent_grades_and_last_grade(
    client: TestClient,
    content: ContentService,
    user: UserId,
    context: AppContext,
) -> None:
    studied = _create(content, user, front="same")
    _create(content, user, front="same")
    # Eight reviews: the response keeps the last six, oldest to newest.
    _insert_reviews(
        context,
        user,
        studied,
        (4, 4, 3, 4, 2, 2, 3, 3),
        date(2026, 11, 1),
    )

    response = _scan(client, _basic_type_id(content, user))

    assert response.status_code == 200, response.text
    notes = {
        item["note_id"]: item for item in response.json()["groups"][0]["notes"]
    }
    record = notes[str(studied.note.id)]
    assert record["reps"] == 8
    assert record["recent_grades"] == [3, 4, 2, 2, 3, 3]
    assert record["last_grade"] == 3
    assert record["last_grade_day"] == "2026-11-08"

    other = next(
        item
        for item in notes.values()
        if item["note_id"] != str(studied.note.id)
    )
    assert other["reps"] == 0
    assert other["recent_grades"] == []
    assert other["last_grade"] is None
    assert other["last_grade_day"] is None


def test_unknown_note_type_and_field_are_rejected(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    missing_type = _scan(client, str(uuid4()))
    assert missing_type.status_code == 404
    assert missing_type.json()["error"]["code"]

    missing_field = _scan(
        client,
        _basic_type_id(content, user),
        field="nope",
    )
    assert missing_field.status_code == 422
    assert missing_field.json()["error"]["code"]


def test_notes_are_user_scoped(
    content: ContentService,
    user: UserId,
) -> None:
    _create(content, user, front="same")
    _create(content, user, front="same")
    note_type_id = content.get_note_type_by_key(user, "basic").id

    other = UserId(uuid4())
    scan = content.find_duplicate_notes(other, note_type_id, "front")

    # Built-in note types are shared, but another user sees none of these notes.
    assert scan.scanned == 0
    assert scan.groups == ()
