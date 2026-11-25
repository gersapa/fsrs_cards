"""Per-deck daily-limit claims at submit time."""

from __future__ import annotations

from uuid import UUID

import pytest
from fsrs_core.kernel.errors import DailyLimitExceeded
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService


def _default_deck(content: ContentService, user: UserId) -> UUID:
    return content.list_decks(user)[0].id


def _new_deck(content: ContentService, user: UserId, name: str):
    preset_id = content.list_decks(user)[0].preset_id
    return content.create_deck(user, name=name, preset_id=preset_id)


def _note(content: ContentService, user: UserId, deck_id: UUID, front: str):
    return content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "Answer"},
        ),
    )


def _submit(
    reviews: ReviewSubmissionService,
    user: UserId,
    note,
    *,
    rating: int = 3,
):
    card = note.cards[0].card
    return reviews.submit(
        user,
        SubmitReviewCommand(
            session_id=None,
            card_id=card.id,
            rating=rating,
            expected_version=card.version,
        ),
    )


def test_deck_limit_rejects_while_the_preset_has_room(
    content: ContentService,
    user: UserId,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]
    content.update_preset(
        user,
        preset.id,
        expected_version=preset.version,
        new_per_day=10,
    )
    deck = _default_deck(content, user)
    content.update_deck(
        user,
        deck,
        new_per_day=1,
        change_new_per_day=True,
    )
    first = _note(content, user, deck, "First")
    second = _note(content, user, deck, "Second")

    _submit(reviews, user, first)
    with pytest.raises(DailyLimitExceeded) as rejected:
        _submit(reviews, user, second)
    assert rejected.value.limit == 1


def test_deck_override_can_exceed_the_preset_limit(
    content: ContentService,
    user: UserId,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]
    content.update_preset(
        user,
        preset.id,
        expected_version=preset.version,
        new_per_day=0,
    )
    deck = _default_deck(content, user)
    content.update_deck(
        user,
        deck,
        new_per_day=1,
        change_new_per_day=True,
    )
    first = _note(content, user, deck, "First")
    second = _note(content, user, deck, "Second")

    _submit(reviews, user, first)
    with pytest.raises(DailyLimitExceeded) as rejected:
        _submit(reviews, user, second)
    assert rejected.value.limit == 1


def test_today_override_supersedes_the_deck_limit(
    content: ContentService,
    user: UserId,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]
    content.update_preset(
        user,
        preset.id,
        expected_version=preset.version,
        new_per_day=10,
    )
    deck = _default_deck(content, user)
    content.update_deck(
        user,
        deck,
        new_per_day=10,
        change_new_per_day=True,
    )
    content.set_deck_today_limits(
        user,
        deck,
        new_per_day=1,
        reviews_per_day=None,
    )
    first = _note(content, user, deck, "First")
    second = _note(content, user, deck, "Second")

    _submit(reviews, user, first)
    with pytest.raises(DailyLimitExceeded) as rejected:
        _submit(reviews, user, second)
    assert rejected.value.limit == 1


def test_claims_count_each_deck_separately(
    content: ContentService,
    user: UserId,
    reviews: ReviewSubmissionService,
) -> None:
    preset = content.list_presets(user)[0]
    content.update_preset(
        user,
        preset.id,
        expected_version=preset.version,
        new_per_day=10,
    )
    deck_a = _default_deck(content, user)
    deck_b = _new_deck(content, user, "B").id
    for deck in (deck_a, deck_b):
        content.update_deck(
            user,
            deck,
            new_per_day=1,
            change_new_per_day=True,
        )
    a_first = _note(content, user, deck_a, "A first")
    a_second = _note(content, user, deck_a, "A second")
    b_first = _note(content, user, deck_b, "B first")

    _submit(reviews, user, a_first)
    # B's own one-card allowance is untouched by A's review.
    _submit(reviews, user, b_first)
    with pytest.raises(DailyLimitExceeded) as rejected:
        _submit(reviews, user, a_second)
    assert rejected.value.limit == 1
