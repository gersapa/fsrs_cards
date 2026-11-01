"""Multiple-choice presentation serving, answering, and review linking."""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest

from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    NoteOptionInput,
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
    return content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="multiple_choice",
            deck_id=_deck_id(content, user),
            fields={"prompt": prompt},
            options=tuple(
                NoteOptionInput(text=text, is_correct=correct)
                for text, correct in options
            ),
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
        selected_option_id=_correct_option_id(note),
    )
    assert answered.is_correct is True
    assert answered.selected_option_id == _correct_option_id(note)
    correct = [option for option in answered.options if option.is_correct]
    assert len(correct) == 1
    assert correct[0].text == "2"

    again = presentations.answer(
        user,  # type: ignore[arg-type]
        view.presentation_id,
        selected_option_id=next(
            option.option_id for option in view.options if option.text == "4"
        ),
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
        selected_option_id=wrong,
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
            selected_option_id=correct,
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
        selected_option_id=correct,
    )
    second = presentations.serve(user, card_id, state.session.id)  # type: ignore[arg-type]
    assert [option.option_id for option in second.options] == list(reversed(first_order))


def test_editing_options_invalidates_unanswered_presentations(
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
    existing = [
        NoteOptionInput(text=option.text, is_correct=option.is_correct, option_id=option.id)
        for option in note.options
    ]
    content.update_note(
        user,  # type: ignore[arg-type]
        note.note.id,
        UpdateNoteCommand(
            options=(
                NoteOptionInput(
                    text="2 (changed)",
                    is_correct=True,
                    option_id=existing[0].option_id,
                ),
                existing[1],
                existing[2],
            )
        ),
    )
    with pytest.raises(PresentationStale):
        presentations.answer(
            user,  # type: ignore[arg-type]
            view.presentation_id,
            selected_option_id=_correct_option_id(note),
        )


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
        selected_option_id=_correct_option_id(note),
    )
    updated_options = tuple(
        NoteOptionInput(
            text=f"{option.text}!",
            is_correct=option.is_correct,
            option_id=option.id,
        )
        for option in note.options
    )
    content.update_note(
        user,  # type: ignore[arg-type]
        note.note.id,
        UpdateNoteCommand(options=updated_options),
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
        selected_option_id=_correct_option_id(note),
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
            selected_option_id=uuid4(),
        )
