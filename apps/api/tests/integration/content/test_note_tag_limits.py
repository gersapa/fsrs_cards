"""Note tag limits: long nested tags and per-note caps."""

from __future__ import annotations

import pytest
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.errors import InvalidNote
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    UpdateNoteCommand,
)
from fsrs_cards_api.modules.content.service import ContentService


def _deck_id(content: ContentService, user: UserId):
    return content.list_decks(user)[0].id


def _create(
    content: ContentService,
    user: UserId,
    tags: tuple[str, ...],
    *,
    front: str = "Question",
):
    return content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=_deck_id(content, user),
            fields={"front": front, "back": "Answer"},
            tags=tags,
        ),
    )


def test_nested_tag_length_boundary(
    content: ContentService,
    user: UserId,
) -> None:
    nested = "uworld::step1::biochemistry::metabolism::" + "x" * 450
    assert len(nested) <= 512
    note = _create(content, user, (nested,))
    assert note.tags == (nested,)

    with pytest.raises(InvalidNote, match="512"):
        _create(content, user, ("x" * 513,), front="Too long")


def test_per_note_tag_count_boundary(
    content: ContentService,
    user: UserId,
) -> None:
    accepted = tuple(f"tag-{index}" for index in range(1_000))
    note = _create(content, user, accepted)
    assert len(note.tags) == 1_000

    with pytest.raises(InvalidNote, match="1,000"):
        _create(
            content,
            user,
            tuple(f"tag-{index}" for index in range(1_001)),
            front="Too many",
        )


def test_per_note_tag_byte_boundary(
    content: ContentService,
    user: UserId,
) -> None:
    # 128 tags of 512 ASCII characters = 65,536 UTF-8 bytes.
    accepted = tuple(
        f"{index:03d}" + "a" * 509 for index in range(128)
    )
    assert sum(len(tag.encode("utf-8")) for tag in accepted) == 65_536
    note = _create(content, user, accepted)
    assert len(note.tags) == 128

    rejected = accepted + ("z",)
    assert sum(len(tag.encode("utf-8")) for tag in rejected) == 65_537
    with pytest.raises(InvalidNote, match="64 KiB"):
        _create(content, user, rejected, front="Too many bytes")


def test_update_replaces_tags_with_the_same_limits(
    content: ContentService,
    user: UserId,
) -> None:
    note = _create(content, user, ("keep",))
    with pytest.raises(InvalidNote, match="1,000"):
        content.update_note(
            user,
            note.note.id,
            UpdateNoteCommand(
                fields=None,
                tags=tuple(f"tag-{index}" for index in range(1_001)),
            ),
        )
    # The update is rejected, so the original tag remains.
    assert content.get_note(user, note.note.id).tags == ("keep",)
