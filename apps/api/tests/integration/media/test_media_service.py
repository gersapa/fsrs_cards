"""Media service behavior against the companion store."""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.media.errors import (
    InvalidMedia,
    MediaInUse,
    MediaNotFound,
    MediaTooLarge,
    UnsupportedMediaType,
)
from fsrs_cards_api.modules.media.imageinfo import MAX_MEDIA_BYTES
from fsrs_cards_api.modules.media.service import MediaService
from tests.support import JPEG_1X1, PNG_1X1, WEBP_1X1, png_with_dimensions


def _deck_id(content: ContentService, user: UserId) -> UUID:
    return content.list_decks(user)[0].id


def _note_with_media(
    content: ContentService,
    user: UserId,
    media_id: UUID,
    *,
    back: str = "answer",
) -> UUID:
    view = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=_deck_id(content, user),
            fields={"front": f"![image](media:{media_id})", "back": back},
        ),
    )
    return view.note.id


def test_upload_dedupes_and_normalizes_metadata(
    context: AppContext,
    user: UserId,
) -> None:
    service: MediaService = context.media_service
    first = service.upload(user, PNG_1X1, r"C:\pictures\pixel.png")
    assert (first.mime_type, first.width, first.height) == ("image/png", 1, 1)
    assert first.original_name == "pixel.png"
    assert first.byte_size == len(PNG_1X1)

    again = service.upload(user, PNG_1X1, "other.png")
    assert again.media_id == first.media_id

    listing = service.list_media(user)
    assert len(listing.items) == 1
    assert listing.items[0].usage_count == 0
    assert listing.total_bytes == len(PNG_1X1)


def test_supported_formats_and_rejections(
    context: AppContext,
    user: UserId,
) -> None:
    service: MediaService = context.media_service
    assert service.upload(user, JPEG_1X1, "photo.jpg").mime_type == "image/jpeg"
    assert service.upload(user, WEBP_1X1, "picture.webp").mime_type == "image/webp"
    assert service.upload(
        user, png_with_dimensions(320, 200), "wide.png"
    ).width == 320

    with pytest.raises(UnsupportedMediaType):
        service.upload(user, b"GIF89a" + b"\x00" * 30, "anim.gif")
    with pytest.raises(MediaTooLarge):
        service.upload(user, b"x" * (MAX_MEDIA_BYTES + 1), "huge.png")
    with pytest.raises(InvalidMedia):
        service.upload(user, b"\x89PNG\r\n\x1a\n\x00\x00", "broken.png")


def test_users_are_isolated(context: AppContext) -> None:
    service: MediaService = context.media_service
    alice = UserId(uuid4())
    bob = UserId(uuid4())
    alice_media = service.upload(alice, PNG_1X1, "alice.png")
    bob_media = service.upload(bob, PNG_1X1, "bob.png")
    assert alice_media.media_id != bob_media.media_id
    assert len(service.list_media(alice).items) == 1
    assert len(service.list_media(bob).items) == 1
    with pytest.raises(MediaNotFound):
        service.get_content(bob, alice_media.media_id)
    with pytest.raises(MediaNotFound):
        service.delete_media(bob, alice_media.media_id)


def test_usage_counts_once_per_note_and_protects_deletion(
    context: AppContext,
    user: UserId,
    content: ContentService,
) -> None:
    service: MediaService = context.media_service
    media = service.upload(user, PNG_1X1, "pixel.png")

    first = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=_deck_id(content, user),
            fields={
                "front": f"![a](media:{media.media_id})",
                "back": f"media:{media.media_id}",
            },
        ),
    )
    second_note = _note_with_media(content, user, media.media_id)
    assert service.list_media(user).items[0].usage_count == 2

    with pytest.raises(MediaInUse) as error:
        service.delete_media(user, media.media_id)
    assert error.value.usage_count == 2

    content.delete_note(user, first.note.id)
    assert service.list_media(user).items[0].usage_count == 1
    content.delete_note(user, second_note)
    assert service.list_media(user).items[0].usage_count == 0

    service.delete_media(user, media.media_id)
    assert service.list_media(user).items == ()
    with pytest.raises(MediaNotFound):
        service.get_content(user, media.media_id)


def test_content_round_trip(context: AppContext, user: UserId) -> None:
    service: MediaService = context.media_service
    media = service.upload(user, JPEG_1X1, "photo.jpg")
    record = service.get_content(user, media.media_id)
    assert record.content == JPEG_1X1
    assert record.mime_type == "image/jpeg"
