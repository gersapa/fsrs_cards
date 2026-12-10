"""Ad-hoc Standard/Forced/Cram queue composition (ADR 0204)."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi.testclient import TestClient
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.sessions.models import SessionScope, SessionSettings
from fsrs_cards_api.modules.sessions.service import SessionService

NOW = datetime.now(UTC)


def _deck_id(content: ContentService, user: object) -> UUID:
    return content.list_decks(user)[0].id  # type: ignore[arg-type]


def _basic(
    content: ContentService,
    user: object,
    *,
    front: str,
    deck_id: UUID | None = None,
):
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id or _deck_id(content, user),
            fields={"front": front, "back": "A"},
        ),
    )


def _save_card(
    context: AppContext,
    user: object,
    card_id: UUID,
    **changes: object,
) -> None:
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))  # type: ignore[arg-type]
        assert card is not None
        uow.cards.save(
            user,  # type: ignore[arg-type]
            replace(card, **changes),
            expected_version=card.version,
        )
        uow.commit()


def _as_review(
    context: AppContext,
    content: ContentService,
    user: object,
    *,
    front: str,
    due: datetime,
    last_review: datetime = NOW - timedelta(days=10),
) -> UUID:
    note = _basic(content, user, front=front)
    card_id = note.cards[0].card.id
    _save_card(
        context,
        user,
        card_id,
        state=State.REVIEW,
        step=None,
        stability=10.0,
        difficulty=5.0,
        due=due,
        last_review=last_review,
        updated_at=NOW,
        reps=5,
    )
    return card_id


def _as_learning(
    context: AppContext,
    content: ContentService,
    user: object,
    *,
    front: str,
    due: datetime,
    last_review: datetime,
) -> UUID:
    note = _basic(content, user, front=front)
    card_id = note.cards[0].card.id
    _save_card(
        context,
        user,
        card_id,
        state=State.LEARNING,
        step=0,
        stability=2.0,
        difficulty=5.0,
        due=due,
        last_review=last_review,
        updated_at=NOW,
        reps=1,
    )
    return card_id


def _ids(candidates: list) -> set[UUID]:
    return {candidate.card.id for candidate in candidates}


def test_modes_compose_the_expected_sets(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    calendar = content.get_settings(user).calendar  # type: ignore[arg-type]
    today_start = calendar.day_start(calendar.study_day(NOW))
    review_due = _as_review(
        context, content, user, front="review due", due=NOW - timedelta(days=1)
    )
    review_future = _as_review(
        context, content, user, front="review future", due=NOW + timedelta(days=10)
    )
    review_future_today = _as_review(
        context,
        content,
        user,
        front="review future today",
        due=NOW + timedelta(days=1),
        last_review=NOW,
    )
    review_due_today = _as_review(
        context,
        content,
        user,
        front="review due today",
        due=NOW - timedelta(days=1),
        last_review=NOW,
    )
    review_future_prev_day = _as_review(
        context,
        content,
        user,
        front="review future previous day",
        due=NOW + timedelta(days=1),
        last_review=today_start - timedelta(seconds=1),
    )
    learning_due = _as_learning(
        context,
        content,
        user,
        front="learning due",
        due=NOW - timedelta(minutes=1),
        last_review=NOW - timedelta(minutes=2),
    )
    learning_future_today = _as_learning(
        context,
        content,
        user,
        front="learning future today",
        due=NOW + timedelta(hours=1),
        last_review=NOW - timedelta(minutes=2),
    )
    learning_future_old = _as_learning(
        context,
        content,
        user,
        front="learning future old",
        due=NOW + timedelta(hours=1),
        last_review=NOW - timedelta(days=2),
    )
    new_note = _basic(content, user, front="new")
    new_card = new_note.cards[0].card.id

    scope = SessionScope()
    settings = SessionSettings()
    standard, _ = sessions.stream_candidates(
        user, scope, settings, now=NOW, mode="standard"
    )
    forced, _ = sessions.stream_candidates(
        user, scope, settings, now=NOW, mode="forced"
    )
    cram, _ = sessions.stream_candidates(user, scope, settings, now=NOW, mode="cram")

    assert _ids(standard) == {
        review_due,
        review_due_today,
        learning_due,
        new_card,
    }
    assert _ids(forced) == {
        review_due,
        review_future,
        review_due_today,
        review_future_prev_day,
        learning_due,
        learning_future_old,
        new_card,
    }
    assert _ids(cram) == {
        review_due,
        review_future,
        review_future_today,
        review_due_today,
        review_future_prev_day,
        learning_due,
        learning_future_today,
        learning_future_old,
        new_card,
    }


def test_forced_and_cram_lift_the_new_limit(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    for index in range(3):
        _basic(content, user, front=f"new {index}")

    scope = SessionScope()
    settings = SessionSettings(new_limit=1)
    standard, _ = sessions.stream_candidates(
        user, scope, settings, now=NOW, mode="standard"
    )
    forced, _ = sessions.stream_candidates(
        user, scope, settings, now=NOW, mode="forced"
    )
    cram, _ = sessions.stream_candidates(user, scope, settings, now=NOW, mode="cram")

    assert len(standard) == 1
    assert len(forced) == 3
    assert len(cram) == 3


def test_forced_lifts_the_review_limit(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    for index in range(3):
        _as_review(
            context,
            content,
            user,
            front=f"review {index}",
            due=NOW - timedelta(days=1),
        )

    scope = SessionScope()
    settings = SessionSettings(review_limit=1)
    standard, _ = sessions.stream_candidates(
        user, scope, settings, now=NOW, mode="standard"
    )
    forced, _ = sessions.stream_candidates(
        user, scope, settings, now=NOW, mode="forced"
    )

    assert len(standard) == 1
    assert len(forced) == 3


def test_forced_lifts_the_review_limit_for_future_reviews(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    future_ids = {
        _as_review(
            context,
            content,
            user,
            front=f"future review {index}",
            due=NOW + timedelta(days=10),
        )
        for index in range(3)
    }

    scope = SessionScope()
    settings = SessionSettings(review_limit=1)
    standard, _ = sessions.stream_candidates(
        user, scope, settings, now=NOW, mode="standard"
    )
    forced, _ = sessions.stream_candidates(
        user, scope, settings, now=NOW, mode="forced"
    )
    cram, _ = sessions.stream_candidates(user, scope, settings, now=NOW, mode="cram")

    assert _ids(standard) == set()
    assert _ids(forced) == future_ids
    assert _ids(cram) == future_ids


def test_cram_excludes_suspended_buried_and_deleted(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    suspended = _basic(content, user, front="suspended").cards[0].card.id
    buried = _basic(content, user, front="buried").cards[0].card.id
    deleted = _basic(content, user, front="deleted").cards[0].card.id
    kept = _basic(content, user, front="kept").cards[0].card.id
    content.suspend_card(user, suspended)  # type: ignore[arg-type]
    content.bury_card(user, buried)  # type: ignore[arg-type]
    content.delete_card(user, deleted)  # type: ignore[arg-type]

    candidates, _ = sessions.stream_candidates(
        user,
        SessionScope(),
        SessionSettings(),
        now=NOW,
        mode="cram",
    )
    assert _ids(candidates) == {kept}


def test_http_queue_is_read_only(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Ad hoc", "back": "A"},
        },
    )
    assert created.status_code == 201, created.text
    card_id = created.json()["cards"][0]["card_id"]

    for mode in ("standard", "forced", "cram"):
        response = client.post(
            "/v1/review/queue",
            json={"scope": {}, "mode": mode},
        )
        assert response.status_code == 200, response.text
        assert [item["card_id"] for item in response.json()["items"]] == [card_id]

    assert client.get("/v1/sessions").json() == []
