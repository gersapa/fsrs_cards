"""End-to-end session and review behavior over the SQLite store."""

from __future__ import annotations

from dataclasses import replace
from uuid import UUID, uuid4

import pytest
from fsrs_core.kernel.errors import DuplicateReview
from fsrs_core.kernel.ids import CardId
from sqlalchemy import insert
from sqlalchemy.exc import IntegrityError

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.sessions.mappers import session_to_values
from fsrs_cards_api.infrastructure.sessions.models import review_sessions
from fsrs_cards_api.modules.content.errors import CardSuspended
from fsrs_cards_api.modules.content.models import (
    CardFilter,
    CreateNoteCommand,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.schemas import submit_review_out
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.errors import (
    EmptySessionScope,
    SessionItemNotFound,
    SessionNotActive,
    SessionNotFound,
)
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")


def _deck_id(content: ContentService, user: UUID) -> UUID:  # type: ignore[arg-type]
    return content.list_decks(user)[0].id  # type: ignore[arg-type]


def _basic(
    content: ContentService,
    user: object,
    *,
    front: str = "Question",
    back: str = "Answer",
    importance_tier: int = 3,
    deck_id: UUID | None = None,
    tags: tuple[str, ...] = (),
):
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id or _deck_id(content, user),  # type: ignore[arg-type]
            fields={"front": front, "back": back},
            tags=tags,
            importance_tier=importance_tier,
        ),
    )


def _start(
    sessions: SessionService,
    user: object,
    *,
    scope: SessionScope | None = None,
    settings: SessionSettings = DETERMINISTIC,
    seed: int | None = 42,
) -> SessionState:
    return sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=scope or SessionScope(),
            settings=settings,
            seed=seed,
        ),
    )


def _submit(
    reviews: ReviewSubmissionService,
    user: object,
    state: SessionState,
    *,
    rating: int = 3,
    review_log_id: UUID | None = None,
):
    item = state.next_item
    assert item is not None
    return reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=rating,
            expected_version=item.card.version,
            review_log_id=review_log_id,
        ),
    )


def test_start_session_plans_due_cards_with_order_and_content(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    _basic(content, user, front="High priority", importance_tier=1)
    content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="cloze",
            deck_id=_deck_id(content, user),  # type: ignore[arg-type]
            fields={"text": "{{c1::One}} and {{c2::Two}}"},
            importance_tier=3,
        ),
    )
    state = _start(sessions, user)
    assert state.session.status == "active"
    assert state.counts.planned == 3
    assert state.session.coverage_json["new"] == 3
    assert state.items[0].importance_tier == 1
    assert state.items[0].importance_value == 90
    assert state.items[0].content.question == "High priority"
    assert {item.importance_tier for item in state.items[1:]} == {3}
    cloze_items = [item for item in state.items if item.content.note_type == "cloze"]
    assert {item.content.ordinal for item in cloze_items} == {1, 2}
    questions = {item.content.question for item in cloze_items}
    assert any("One" in question for question in questions)
    assert any("Two" in question for question in questions)
    assert all("[...]" in question for question in questions)
    assert state.next_item is not None
    assert state.next_item.item.id == state.items[0].item.id


def test_review_updates_card_item_logs_and_statistics(
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    note = _basic(content, user)
    state = _start(sessions, user)
    submitted = _submit(reviews, user, state, rating=3)

    assert submitted.result.card.reps == 1
    assert submitted.result.card.version == 1
    assert submitted.result.log.card_id == note.cards[0].card.id
    assert submitted.state is not None
    assert submitted.state.counts.reviewed == 1
    assert submitted.state.counts.planned == 0
    assert submitted.state.session.status == "ended"
    assert submitted.state.session.ended_reason == "completed"

    refreshed = content.get_note(user, note.note.id)  # type: ignore[arg-type]
    assert refreshed.cards[0].card.reps == 1
    assert refreshed.cards[0].card.id == submitted.result.card.id

    history = reviews.history(user, note.cards[0].card.id)  # type: ignore[arg-type]
    assert len(history) == 1
    assert history[0].id == submitted.result.log.id

    report = reviews.stats_summary(user)  # type: ignore[arg-type]
    assert report.summary.lapses.reviews == 0
    assert report.kind_breakdown == {"normal": 1}
    assert any(day.reviews == 1 for day in report.summary.workload.days)


def test_daily_new_limit_bounds_the_planned_queue(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset = content.list_presets(user)[0]  # type: ignore[arg-type]
    content.update_preset(
        user,  # type: ignore[arg-type]
        preset.id,
        expected_version=preset.version,
        new_per_day=1,
    )
    for index in range(3):
        _basic(content, user, front=f"Q{index}", back=f"A{index}")
    state = _start(sessions, user)
    assert state.counts.planned == 1


def test_starting_again_pauses_the_previous_session(
    context: AppContext,
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    _basic(content, user)
    first = _start(sessions, user)
    second = _start(sessions, user)

    sessions_list = sessions.list_sessions(user, limit=10)  # type: ignore[arg-type]
    statuses = {session.id: session.status for session in sessions_list}
    assert statuses[first.session.id] == "paused"
    assert statuses[second.session.id] == "active"
    assert first.session.id != second.session.id

    # The partial unique index enforces one active session per user in SQLite.
    duplicate = replace(second.session, id=uuid4())
    with pytest.raises(IntegrityError):
        with context.session_factory() as session:
            session.execute(
                insert(review_sessions).values(**session_to_values(duplicate))
            )
            session.commit()


def test_pause_resume_and_skip(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    _basic(content, user)
    _basic(content, user, front="Second", back="Answer")
    state = _start(sessions, user)
    assert state.counts.planned == 2

    paused = sessions.pause_session(user, state.session.id)  # type: ignore[arg-type]
    assert paused.session.status == "paused"
    assert sessions.get_active_state(user) is None  # type: ignore[arg-type]

    resumed = sessions.resume_session(user, state.session.id)  # type: ignore[arg-type]
    assert resumed.session.status == "active"

    first_item = resumed.next_item
    assert first_item is not None
    after_skip = sessions.skip_item(user, first_item.item.id)  # type: ignore[arg-type]
    assert after_skip.counts.skipped == 1
    assert after_skip.counts.planned == 1

    second_item = after_skip.next_item
    assert second_item is not None
    ended = sessions.skip_item(user, second_item.item.id)  # type: ignore[arg-type]
    assert ended.counts.planned == 0
    assert ended.session.status == "ended"
    assert ended.session.ended_reason == "completed"


def test_idempotent_review_retry_keeps_one_log_and_item_link(
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    note = _basic(content, user)
    state = _start(sessions, user)
    log_id = uuid4()
    first = _submit(reviews, user, state, review_log_id=log_id)
    retry = _submit(reviews, user, state, review_log_id=log_id)

    assert first.result.log.id == retry.result.log.id == log_id
    assert retry.result.card.reps == 1
    history = reviews.history(user, note.cards[0].card.id)  # type: ignore[arg-type]
    assert len(history) == 1

    final_state = sessions.get_session_state(user, state.session.id)  # type: ignore[arg-type]
    assert final_state.counts.reviewed == 1
    linked = next(
        item.item
        for item in final_state.items
        if item.card.id == note.cards[0].card.id
    )
    assert linked.log_id == log_id


def test_a_card_suspended_after_session_start_cannot_be_graded(
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    _basic(content, user)
    state = _start(sessions, user)
    item = state.next_item
    assert item is not None
    content.suspend_card(user, item.card.id)  # type: ignore[arg-type]

    with pytest.raises(CardSuspended):
        _submit(reviews, user, state)


def test_reusing_an_existing_log_id_for_a_planned_item_is_rejected(
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    _basic(content, user, front="First")
    _basic(content, user, front="Second")
    state = _start(sessions, user)
    log_id = uuid4()
    first = _submit(reviews, user, state, review_log_id=log_id)

    next_state = sessions.get_session_state(  # type: ignore[arg-type]
        user, state.session.id
    )
    with pytest.raises(DuplicateReview):
        _submit(reviews, user, next_state, review_log_id=log_id)

    assert first.result.log.id == log_id


def test_review_delta_matches_the_full_state(
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    _basic(content, user, front="First")
    _basic(content, user, front="Second")
    state = _start(sessions, user)
    submission = _submit(reviews, user, state)

    full = submit_review_out(submission.result, submission.state)
    delta = submit_review_out(
        submission.result, submission.state, include="delta"
    )

    assert full.session is not None
    assert delta.session is None
    assert delta.delta is not None
    assert delta.delta.session.session_id == full.session.session.session_id
    assert delta.delta.counts == full.session.counts
    assert delta.delta.next_item is not None
    assert delta.delta.next_item.item_id == full.session.next_item_id


def test_review_validation_errors(
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    _basic(content, user)
    state = _start(sessions, user)
    assert state.next_item is not None
    card_id = state.next_item.card.id

    with pytest.raises(SessionNotFound):
        reviews.submit(
            user,  # type: ignore[arg-type]
            SubmitReviewCommand(
                session_id=uuid4(),
                card_id=card_id,
                rating=3,
            ),
        )
    with pytest.raises(SessionItemNotFound):
        reviews.submit(
            user,  # type: ignore[arg-type]
            SubmitReviewCommand(
                session_id=state.session.id,
                card_id=uuid4(),
                rating=3,
            ),
        )

    ended = sessions.end_session(
        user,  # type: ignore[arg-type]
        state.session.id,
        reason="manual",
    )
    assert ended.session.status == "ended"
    with pytest.raises(SessionNotActive):
        _submit(reviews, user, ended)


def test_scope_deck_tag_group_and_selection(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    deck_a = content.create_deck(
        user,  # type: ignore[arg-type]
        name="A",
        preset_id=preset_id,
    )
    deck_b = content.create_deck(
        user,  # type: ignore[arg-type]
        name="B",
        preset_id=preset_id,
    )
    note_a = _basic(content, user, front="A", deck_id=deck_a.id)
    _basic(content, user, front="B", deck_id=deck_b.id, tags=("tagged",))

    by_deck = _start(
        sessions,
        user,
        scope=SessionScope(deck_ids=(deck_a.id,)),
    )
    assert {item.content.note_id for item in by_deck.items} == {note_a.note.id}

    by_tag = _start(
        sessions,
        user,
        scope=SessionScope(tag="tagged"),
    )
    assert len(by_tag.items) == 1
    assert by_tag.items[0].content.question == "B"

    card_id = CardId(note_a.cards[0].card.id)
    by_selection = _start(
        sessions,
        user,
        scope=SessionScope(card_ids=(card_id,)),
    )
    assert [item.card.id for item in by_selection.items] == [card_id]

    snapshot = content.create_group(
        user,  # type: ignore[arg-type]
        name="Snapshot",
        kind="snapshot",
        filter_json={"schema_version": 1},
    )
    content.set_group_members(
        user,  # type: ignore[arg-type]
        snapshot.id,
        [card_id],
    )
    by_snapshot = _start(
        sessions,
        user,
        scope=SessionScope(group_id=snapshot.id),
    )
    assert [item.card.id for item in by_snapshot.items] == [card_id]

    dynamic = content.create_group(
        user,  # type: ignore[arg-type]
        name="Dynamic A",
        kind="dynamic",
        filter_json={
            "schema_version": 1,
            "deck_ids": [str(deck_a.id)],
            "include_subdecks": True,
        },
    )
    by_dynamic = _start(
        sessions,
        user,
        scope=SessionScope(group_id=dynamic.id),
    )
    assert [item.card.id for item in by_dynamic.items] == [card_id]


def test_query_scope_matches_descendant_tags(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    _basic(content, user, front="Parent", tags=("physiology",))
    _basic(content, user, front="Child", tags=("physiology::cardio",))
    _basic(content, user, front="Other", tags=("other",))

    by_query = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(query="tag:physiology", include_new=True),
            settings=DETERMINISTIC,
            seed=42,
            filtered=True,
        ),
    )
    assert {item.content.question for item in by_query.items} == {
        "Parent",
        "Child",
    }
    assert by_query.session.scope_json["query"] == "tag:physiology"
    assert by_query.session.scope.query == "tag:physiology"

    # The legacy ``tag`` scope stays an exact match, so the parent tag alone
    # does not include its descendants. The sidebar therefore uses ``query``.
    exact = sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=SessionScope(tag="physiology", include_new=True),
            settings=DETERMINISTIC,
            seed=42,
            filtered=True,
        ),
    )
    assert {item.content.question for item in exact.items} == {"Parent"}

    card_ids = {item.card.id for item in by_query.items}
    assert set(content.search_card_ids(user, "tag:physiology")) == card_ids  # type: ignore[arg-type]


def test_empty_scope_is_rejected(
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    _basic(content, user)
    state = _start(sessions, user)
    _submit(reviews, user, state)
    with pytest.raises(EmptySessionScope):
        _start(sessions, user)


def test_scope_card_ids_are_active_content_only(
    content: ContentService,
    user: object,
    sessions: SessionService,
) -> None:
    note = _basic(content, user)
    content.delete_note(user, note.note.id)  # type: ignore[arg-type]
    ids = content.scope_card_ids(
        user,  # type: ignore[arg-type]
        CardFilter(),
    )
    assert note.cards[0].card.id not in ids
    with pytest.raises(EmptySessionScope):
        _start(sessions, user)


def test_preview_reports_all_ratings(
    content: ContentService,
    user: object,
    sessions: SessionService,
    reviews: ReviewSubmissionService,
) -> None:
    note = _basic(content, user)
    _start(sessions, user)
    preview = reviews.preview(user, note.cards[0].card.id)  # type: ignore[arg-type]
    assert set(int(rating) for rating in preview.outcomes) == {1, 2, 3, 4}
    assert 0 <= preview.retrievability <= 1
    assert preview.outcomes  # outcomes are present for every rating


def test_rendering_for_each_note_type(
    content: ContentService,
    user: object,
) -> None:
    reversed_note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic_reversed",
            deck_id=_deck_id(content, user),  # type: ignore[arg-type]
            fields={"front": "Front", "back": "Back", "source": "Chapter 1"},
        ),
    )
    contents = content.card_contents(
        user,  # type: ignore[arg-type]
        tuple(CardId(card.card.id) for card in reversed_note.cards),
    )
    pairs = {
        (
            contents[CardId(card.card.id)].question,
            contents[CardId(card.card.id)].answer,
        )
        for card in reversed_note.cards
    }
    assert pairs == {
        ("Front", "Front\n\n<hr id=answer>\n\nBack\n\nChapter 1"),
        ("Back", "Back\n\n<hr id=answer>\n\nFront\n\nChapter 1"),
    }

    multiple_choice = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="multiple_choice",
            deck_id=_deck_id(content, user),  # type: ignore[arg-type]
            fields={
                "front": "Which is prime?",
                "choice_1": "2",
                "choice_2": "4",
                "correct": "a",
                "source": "OpenStax",
            },
        ),
    )
    content_view = content.card_contents(
        user,  # type: ignore[arg-type]
        (CardId(multiple_choice.cards[0].card.id),),
    )[CardId(multiple_choice.cards[0].card.id)]
    assert content_view.question == "Which is prime?"
    assert [option.text for option in content_view.options] == ["2", "4"]
    assert content_view.allows_multiple_correct is False
    assert content_view.multiple_correct_answers is False
    assert content_view.answer.startswith("Which is prime?\n\nCorrect answer(s):")
    assert content_view.answer.rstrip().endswith("\n\nOpenStax")
    assert [segment.kind for segment in content_view.front_segments] == [
        "text",
        "choices",
    ]
    assert [segment.kind for segment in content_view.answer_segments] == [
        "text",
        "choices",
        "text",
        "correct_answers",
        "text",
    ]

    noted = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic_user_ai_note",
            deck_id=_deck_id(content, user),  # type: ignore[arg-type]
            fields={
                "front": "Question",
                "back": "Answer",
                "source": "",
                "User Note": "my mnemonic",
                "AI Note": "drafted explanation",
            },
        ),
    )
    noted_view = content.card_contents(
        user,  # type: ignore[arg-type]
        (CardId(noted.cards[0].card.id),),
    )[CardId(noted.cards[0].card.id)]
    noted_kinds = [segment.kind for segment in noted_view.answer_segments]
    assert "user_note" in noted_kinds
    assert "ai_note" in noted_kinds
    assert "my mnemonic" in noted_view.answer
    assert "drafted explanation" in noted_view.answer

    blank_note = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic_user_ai_note",
            deck_id=_deck_id(content, user),  # type: ignore[arg-type]
            fields={
                "front": "Question",
                "back": "Answer",
                "source": "",
                "User Note": "",
                "AI Note": "drafted only",
            },
        ),
    )
    blank_view = content.card_contents(
        user,  # type: ignore[arg-type]
        (CardId(blank_note.cards[0].card.id),),
    )[CardId(blank_note.cards[0].card.id)]
    blank_kinds = [segment.kind for segment in blank_view.answer_segments]
    assert "user_note" not in blank_kinds
    assert "ai_note" in blank_kinds


def test_buried_cards_leave_new_sessions(
    content: ContentService,
    sessions: SessionService,
    user: UUID,
) -> None:
    buried = _basic(content, user, front="Buried")
    kept = _basic(content, user, front="Kept")
    buried_card_id = buried.cards[0].card.id
    content.bury_card(user, buried_card_id)

    state = sessions.start_session(
        user,
        StartSessionCommand(
            scope=SessionScope(include_new=True),
            settings=DETERMINISTIC,
        ),
    )
    card_ids = {item.card.id for item in state.items}
    assert buried_card_id not in card_ids
    assert kept.cards[0].card.id in card_ids
