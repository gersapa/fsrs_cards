"""Multiple-choice presentation serving, answering, and review linking."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest

from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    NoteView,
    UpdateNoteCommand,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.errors import (
    InvalidPresentationOption,
    NotMultipleChoice,
    PresentationNotAnswered,
    PresentationStale,
)
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.presentation_service import PresentationService
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.errors import SessionNotActive
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    SessionState,
    StartSessionCommand,
)
from fsrs_cards_api.modules.sessions.service import SessionService

DETERMINISTIC = SessionSettings(randomization_mode="off")


class _MutableClock:
    def __init__(self, now: datetime) -> None:
        self._now = now

    def now_utc(self) -> datetime:
        return self._now

    def advance(self, delta: timedelta) -> None:
        self._now += delta


def _deck_id(content: ContentService, user: object) -> UUID:
    return content.list_decks(user)[0].id  # type: ignore[arg-type]


def _mc_note(
    content: ContentService,
    user: object,
    *,
    prompt: str = "Which is prime?",
    options: tuple[tuple[str, bool], ...] = (
        ("2", True),
        ("4", False),
        ("6", False),
    ),
) -> NoteView:
    fields = {"front": prompt, "correct": ""}
    letters: list[str] = []
    for index, (text, correct) in enumerate(options):
        fields[f"choice_{index + 1}"] = text
        if correct:
            letters.append(chr(ord("a") + index))
    fields["correct"] = ",".join(letters)
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="multiple_choice",
            deck_id=_deck_id(content, user),
            fields=fields,
        ),
    )


def _start(
    sessions: SessionService,
    user: object,
    *,
    scope: SessionScope | None = None,
) -> SessionState:
    return sessions.start_session(
        user,  # type: ignore[arg-type]
        StartSessionCommand(
            scope=scope or SessionScope(),
            settings=DETERMINISTIC,
            seed=9,
        ),
    )


def _correct_option_id(note: NoteView) -> UUID:
    return next(option.id for option in note.options if option.is_correct)


def test_serve_hides_correctness_and_answer_reveals_it(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
) -> None:
    note = _mc_note(content, user)
    state = _start(sessions, user)
    assert state.next_item is not None
    card_id = state.next_item.card.id

    view = presentations.serve(user, card_id, state.session.id)  # type: ignore[arg-type]
    assert view.question == "Which is prime?"
    assert len(view.options) == 3
    assert [option.display_position for option in view.options] == [0, 1, 2]
    assert all(option.is_correct is None for option in view.options)
    assert {option.text for option in view.options} == {"2", "4", "6"}

    answered = presentations.answer(
        user,  # type: ignore[arg-type]
        view.presentation_id,
        selected_option_ids=[_correct_option_id(note)],
    )
    assert answered.is_correct is True
    assert answered.selected_option_id == _correct_option_id(note)
    correct = [option for option in answered.options if option.is_correct]
    assert len(correct) == 1
    assert correct[0].text == "2"

    again = presentations.answer(
        user,  # type: ignore[arg-type]
        view.presentation_id,
        selected_option_ids=[
            next(option.option_id for option in view.options if option.text == "4")
        ],
    )
    assert again.selected_option_id == _correct_option_id(note)
    assert again.is_correct is True


def test_wrong_selection_is_recorded_false(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
) -> None:
    _mc_note(content, user)
    state = _start(sessions, user)
    assert state.next_item is not None
    view = presentations.serve(
        user,  # type: ignore[arg-type]
        state.next_item.card.id,
        state.session.id,
    )
    wrong = next(option.option_id for option in view.options if option.text == "4")
    answered = presentations.answer(
        user,  # type: ignore[arg-type]
        view.presentation_id,
        selected_option_ids=[wrong],
    )
    assert answered.is_correct is False
    assert answered.selected_option_id == wrong


def test_serving_repeatedly_never_keeps_a_carried_option_in_place(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
) -> None:
    note = _mc_note(
        content,
        user,
        options=(("A", True), ("B", False), ("C", False), ("D", False)),
    )
    state = _start(sessions, user)
    assert state.next_item is not None
    card_id = state.next_item.card.id
    correct = _correct_option_id(note)

    previous_positions: dict[UUID, int] = {}
    for _ in range(6):
        view = presentations.serve(user, card_id, state.session.id)  # type: ignore[arg-type]
        for index, option in enumerate(view.options):
            if option.option_id in previous_positions:
                assert previous_positions[option.option_id] != index
        previous_positions = {
            option.option_id: option.display_position for option in view.options
        }
        presentations.answer(
            user,  # type: ignore[arg-type]
            view.presentation_id,
            selected_option_ids=[correct],
        )


def test_two_options_swap_between_presentations(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
) -> None:
    note = _mc_note(content, user, options=(("Yes", True), ("No", False)))
    state = _start(sessions, user)
    assert state.next_item is not None
    card_id = state.next_item.card.id
    correct = _correct_option_id(note)

    first = presentations.serve(user, card_id, state.session.id)  # type: ignore[arg-type]
    first_order = [option.option_id for option in first.options]
    presentations.answer(
        user,  # type: ignore[arg-type]
        first.presentation_id,
        selected_option_ids=[correct],
    )
    second = presentations.serve(user, card_id, state.session.id)  # type: ignore[arg-type]
    assert [option.option_id for option in second.options] == list(reversed(first_order))


def test_editing_options_invalidates_unanswered_presentations(
    database_url: str,
) -> None:
    # Use a mutable clock so the edit is unambiguously later than the serve;
    # the system clock can return the same instant for both operations.
    clock = _MutableClock(datetime(2026, 1, 1, 9, 0, tzinfo=UTC))
    context = create_app_context(
        database_url=database_url,
        environment="test",
        clock=clock,
    )
    try:
        content = context.content_service
        user = context.local_profile_id()
        content.ensure_defaults(user)
        note = _mc_note(content, user)
        state = _start(context.session_service, user)
        assert state.next_item is not None
        view = context.presentation_service.serve(
            user,
            state.next_item.card.id,
            state.session.id,
        )
        clock.advance(timedelta(seconds=1))
        fields = dict(note.note.fields)
        fields["choice_1"] = "2 (changed)"
        content.update_note(
            user,
            note.note.id,
            UpdateNoteCommand(fields=fields),
        )
        with pytest.raises(PresentationStale):
            context.presentation_service.answer(
                user,
                view.presentation_id,
                selected_option_ids=[_correct_option_id(note)],
            )
    finally:
        context.dispose()


def test_answered_presentation_keeps_a_text_snapshot(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
) -> None:
    note = _mc_note(content, user)
    state = _start(sessions, user)
    assert state.next_item is not None
    view = presentations.serve(
        user,  # type: ignore[arg-type]
        state.next_item.card.id,
        state.session.id,
    )
    presentations.answer(
        user,  # type: ignore[arg-type]
        view.presentation_id,
        selected_option_ids=[_correct_option_id(note)],
    )
    fields = {
        name: (
            f"{value}!"
            if name.startswith("choice_") and value
            else value
        )
        for name, value in note.note.fields.items()
    }
    content.update_note(
        user,  # type: ignore[arg-type]
        note.note.id,
        UpdateNoteCommand(fields=fields),
    )
    stored = presentations.get(user, view.presentation_id)  # type: ignore[arg-type]
    assert {option.text for option in stored.options} == {option.text for option in view.options}


def test_review_links_the_presentation_and_rating_is_independent(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
    reviews: ReviewSubmissionService,
) -> None:
    note = _mc_note(content, user)
    state = _start(sessions, user)
    assert state.next_item is not None
    view = presentations.serve(
        user,  # type: ignore[arg-type]
        state.next_item.card.id,
        state.session.id,
    )
    presentations.answer(
        user,  # type: ignore[arg-type]
        view.presentation_id,
        selected_option_ids=[_correct_option_id(note)],
    )
    submission = reviews.submit(
        user,  # type: ignore[arg-type]
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=state.next_item.card.id,
            rating=1,
            review_log_id=uuid4(),
            presentation_id=view.presentation_id,
        ),
    )
    assert int(submission.result.log.rating) == 1
    stored = presentations.get(user, view.presentation_id)  # type: ignore[arg-type]
    assert stored.review_log_id == submission.result.log.id


def test_review_requires_an_answered_presentation(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
    reviews: ReviewSubmissionService,
) -> None:
    _mc_note(content, user)
    state = _start(sessions, user)
    assert state.next_item is not None
    view = presentations.serve(
        user,  # type: ignore[arg-type]
        state.next_item.card.id,
        state.session.id,
    )
    with pytest.raises(PresentationNotAnswered):
        reviews.submit(
            user,  # type: ignore[arg-type]
            SubmitReviewCommand(
                session_id=state.session.id,
                card_id=state.next_item.card.id,
                rating=3,
                presentation_id=view.presentation_id,
            ),
        )


def test_serve_validations(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
) -> None:
    basic = content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=_deck_id(content, user),
            fields={"front": "Q", "back": "A"},
        ),
    )
    mc = _mc_note(content, user)
    state = _start(sessions, user)
    with pytest.raises(NotMultipleChoice):
        presentations.serve(
            user,  # type: ignore[arg-type]
            basic.cards[0].card.id,
            state.session.id,
        )

    ended = sessions.end_session(user, state.session.id)  # type: ignore[arg-type]
    assert ended.session.status == "ended"
    with pytest.raises(SessionNotActive):
        presentations.serve(
            user,  # type: ignore[arg-type]
            mc.cards[0].card.id,
            state.session.id,
        )


def test_invalid_selected_option_is_rejected(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
) -> None:
    _mc_note(content, user)
    state = _start(sessions, user)
    assert state.next_item is not None
    view = presentations.serve(
        user,  # type: ignore[arg-type]
        state.next_item.card.id,
        state.session.id,
    )
    with pytest.raises(InvalidPresentationOption):
        presentations.answer(
            user,  # type: ignore[arg-type]
            view.presentation_id,
            selected_option_ids=[uuid4()],
        )


def _enable_multi_answer(content: ContentService, user: object) -> None:
    note_type = next(
        item
        for item in content.list_note_types(user)  # type: ignore[arg-type]
        if item.key == "multiple_choice"
    )
    content.update_note_type_options(
        user,  # type: ignore[arg-type]
        note_type.id,
        latex_header=note_type.latex_header,
        latex_footer=note_type.latex_footer,
        latex_svg=note_type.latex_svg,
        allows_multiple_correct=True,
    )


def test_multi_answer_requires_the_exact_correct_set(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
) -> None:
    _enable_multi_answer(content, user)
    _mc_note(
        content,
        user,
        options=(("2", True), ("4", True), ("6", False)),
    )
    state = _start(sessions, user)
    assert state.next_item is not None
    first = presentations.serve(
        user,  # type: ignore[arg-type]
        state.next_item.card.id,
        state.session.id,
    )
    correct_ids = [
        option.option_id for option in first.options if option.text in {"2", "4"}
    ]
    answered = presentations.answer(
        user,  # type: ignore[arg-type]
        first.presentation_id,
        selected_option_ids=correct_ids,
    )
    assert answered.is_correct is True
    assert set(answered.selected_option_ids) == set(correct_ids)
    assert all(
        option.selected == (option.option_id in correct_ids)
        for option in answered.options
    )

    second = presentations.serve(
        user,  # type: ignore[arg-type]
        state.next_item.card.id,
        state.session.id,
    )
    partial = presentations.answer(
        user,  # type: ignore[arg-type]
        second.presentation_id,
        selected_option_ids=[correct_ids[0]],
    )
    assert partial.is_correct is False


def test_single_answer_type_rejects_a_multi_selection(
    content: ContentService,
    user: object,
    sessions: SessionService,
    presentations: PresentationService,
) -> None:
    _mc_note(content, user)
    state = _start(sessions, user)
    assert state.next_item is not None
    view = presentations.serve(
        user,  # type: ignore[arg-type]
        state.next_item.card.id,
        state.session.id,
    )
    with pytest.raises(InvalidPresentationOption):
        presentations.answer(
            user,  # type: ignore[arg-type]
            view.presentation_id,
            selected_option_ids=[
                view.options[0].option_id,
                view.options[1].option_id,
            ],
        )
