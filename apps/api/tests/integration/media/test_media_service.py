"""Media service behavior against the companion store."""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.modules.content.media_usage import ContentMediaUsageService
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.media import service as media_service_module
from fsrs_cards_api.modules.media.errors import (
    InvalidMedia,
    InvalidMediaTag,
    MediaInUse,
    MediaNotFound,
    MediaTooLarge,
    UnsupportedMediaType,
)
from fsrs_cards_api.modules.media.query import MediaQuery
from fsrs_cards_api.modules.media.service import MediaService
from tests.support import (
    JPEG_1X1,
    PNG_1X1,
    SVG_DIAGRAM,
    WEBP_1X1,
    mp3_cbr,
    mp4_with_video,
    png_with_dimensions,
)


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
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service: MediaService = context.media_service
    assert service.upload(user, JPEG_1X1, "photo.jpg").mime_type == "image/jpeg"
    assert service.upload(user, WEBP_1X1, "picture.webp").mime_type == "image/webp"
    assert service.upload(
        user, png_with_dimensions(320, 200), "wide.png"
    ).width == 320
    diagram = service.upload(user, SVG_DIAGRAM, "diagram.svg")
    assert (diagram.mime_type, diagram.width, diagram.height) == (
        "image/svg+xml",
        320,
        160,
    )

    video = service.upload(user, mp4_with_video(320, 240, 1000), "clip.mp4")
    assert (video.mime_type, video.width, video.height) == (
        "video/mp4",
        320,
        240,
    )
    assert video.duration_ms == 1000
    audio = service.upload(user, mp3_cbr(4), "voice.mp3")
    assert audio.mime_type == "audio/mpeg"
    assert audio.width is None and audio.duration_ms is not None

    with pytest.raises(UnsupportedMediaType):
        service.upload(user, b"GIF89a" + b"\x00" * 30, "anim.gif")
    with monkeypatch.context() as patch:
        patch.setattr(media_service_module, "MAX_UPLOAD_BYTES", 10)
        with pytest.raises(MediaTooLarge):
            service.upload(user, b"x" * 11, "huge.png")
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
    # Content survives soft deletion so the recycle bin can render it.
    assert service.get_content(user, media.media_id).content == PNG_1X1
    assert service.list_media(user, MediaQuery(deleted=True)).items[0].deleted_at is not None


def test_content_round_trip(context: AppContext, user: UserId) -> None:
    service: MediaService = context.media_service
    media = service.upload(user, JPEG_1X1, "photo.jpg")
    record = service.get_content(user, media.media_id)
    assert record.content == JPEG_1X1
    assert record.mime_type == "image/jpeg"


def _upload(
    context: AppContext,
    user: UserId,
    name: str,
    width: int,
    height: int,
) -> UUID:
    media = context.media_service.upload(
        user,
        png_with_dimensions(width, height),
        name,
    )
    return media.media_id


def _note_using(
    content: ContentService,
    user: UserId,
    media_id: UUID,
    *,
    title: str,
) -> UUID:
    view = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=_deck_id(content, user),
            fields={"front": title, "back": f"media:{media_id}"},
        ),
    )
    return view.note.id


def test_list_query_filters_sorts_and_pages(
    context: AppContext,
    user: UserId,
) -> None:
    service: MediaService = context.media_service
    for index, name in enumerate(("c.png", "a.png", "b.png")):
        _upload(context, user, name, 10 + index, 10)

    first = service.list_media(
        user,
        MediaQuery(sort="name", direction="asc", limit=2),
    )
    assert [item.original_name for item in first.items] == ["a.png", "b.png"]
    assert (first.total, first.offset, first.limit) == (3, 0, 2)
    assert first.kind_counts.image == 3

    second = service.list_media(
        user,
        MediaQuery(sort="name", direction="asc", limit=2, offset=2),
    )
    assert [item.original_name for item in second.items] == ["c.png"]
    assert (second.total, second.offset, second.limit) == (3, 2, 2)

    # UUID search is supported, so use a query that cannot occur in a random
    # media id and only matches the intended file name.
    searched = service.list_media(user, MediaQuery(q="a.png"))
    assert [item.original_name for item in searched.items] == ["a.png"]


def test_detail_returns_references_with_title_and_deck(
    context: AppContext,
    user: UserId,
    content: ContentService,
) -> None:
    service: MediaService = context.media_service
    media_id = _upload(context, user, "pixel.png", 3, 3)
    _note_using(content, user, media_id, title="Spanish verbs")

    detail = service.get_detail(user, media_id)

    assert detail.item.usage_count == 1
    assert detail.used_by[0].title == "Spanish verbs"
    assert detail.used_by[0].deck_path == content.list_decks(user)[0].name
    assert detail.used_by_truncated is False


def test_detail_caps_references_and_reports_truncation(
    context: AppContext,
    user: UserId,
    content: ContentService,
) -> None:
    service: MediaService = context.media_service
    media_id = _upload(context, user, "pixel.png", 4, 4)
    _note_using(content, user, media_id, title="First")
    _note_using(content, user, media_id, title="Second")

    detail = service.get_detail(user, media_id, used_by_limit=1)

    assert detail.item.usage_count == 2
    assert len(detail.used_by) == 1
    assert detail.used_by_truncated is True


def test_detail_is_user_scoped(context: AppContext, user: UserId) -> None:
    service: MediaService = context.media_service
    media_id = _upload(context, user, "pixel.png", 5, 5)
    other = UserId(uuid4())
    with pytest.raises(MediaNotFound):
        service.get_detail(other, media_id)


def test_bulk_delete_keeps_used_and_reports_missing(
    context: AppContext,
    user: UserId,
    content: ContentService,
) -> None:
    service: MediaService = context.media_service
    used = _upload(context, user, "used.png", 6, 6)
    free_a = _upload(context, user, "free-a.png", 7, 7)
    free_b = _upload(context, user, "free-b.png", 8, 8)
    _note_using(content, user, used, title="Uses the first")
    missing = uuid4()

    result = service.bulk_delete(user, [used, free_a, free_b, missing])

    assert set(result.deleted) == {free_a, free_b}
    assert result.in_use == (used,)
    assert result.missing == (missing,)
    assert service.get_detail(user, used).item.usage_count == 1
    with pytest.raises(MediaNotFound):
        service.get_detail(user, free_a)
    with pytest.raises(MediaNotFound):
        service.get_detail(user, free_b)


def test_delete_unused_respects_kind_and_query(
    context: AppContext,
    user: UserId,
    content: ContentService,
) -> None:
    service: MediaService = context.media_service
    keep = _upload(context, user, "keep.png", 9, 9)
    drop_a = _upload(context, user, "drop-a.png", 10, 10)
    drop_b = _upload(context, user, "drop-b.png", 11, 11)
    _note_using(content, user, keep, title="Keeps it")

    result = service.delete_unused(user, kind="image", query="drop")

    assert set(result.deleted) == {drop_a, drop_b}
    assert result.in_use == ()
    assert service.get_detail(user, keep).item.usage_count == 1

    second = service.delete_unused(user)
    assert second.deleted == ()
    assert second.in_use == (keep,)


def test_rename_refreshes_the_index_and_keeps_content(
    context: AppContext,
    user: UserId,
) -> None:
    service: MediaService = context.media_service
    uploaded = service.upload(user, PNG_1X1, "before.png")

    updated = service.update_media(
        user,
        uploaded.media_id,
        original_name="after.png",
        tags=["Anatomy", "heart"],
    )

    assert updated.item.original_name == "after.png"
    assert updated.item.tags == ("anatomy", "heart")
    assert service.get_content(user, uploaded.media_id).content == PNG_1X1
    assert context.media_store.blob_root is not None
    index = (context.media_store.blob_root / "media-index.csv").read_text(
        encoding="utf-8"
    )
    import csv
    import io

    row = next(
        item
        for item in csv.DictReader(io.StringIO(index))
        if item["media_id"] == str(uploaded.media_id)
    )
    assert row["original_name"] == "after.png"
    # The friendly storage name is historical and deliberately unchanged.
    assert row["storage_name"].endswith("before.png")


def test_bulk_tags_are_atomic_when_a_cap_is_exceeded(
    context: AppContext,
    user: UserId,
) -> None:
    service: MediaService = context.media_service
    uploaded = service.upload(user, PNG_1X1, "capped.png")
    service.update_media(
        user,
        uploaded.media_id,
        tags=[f"tag-{index}" for index in range(32)],
    )

    with pytest.raises(InvalidMediaTag):
        service.bulk_tags(user, [uploaded.media_id], add=["one-more"])

    detail = service.get_detail(user, uploaded.media_id)
    assert len(detail.item.tags) == 32


def test_recycle_bin_service_restore_purge_and_empty(
    context: AppContext,
    user: UserId,
) -> None:
    service: MediaService = context.media_service
    first = service.upload(user, PNG_1X1, "first.png")
    second = service.upload(user, png_with_dimensions(3, 4), "second.png")
    service.delete_media(user, first.media_id)
    service.delete_media(user, second.media_id)

    bin_items = service.list_media(user, MediaQuery(deleted=True)).items
    assert {item.media_id for item in bin_items} == {
        first.media_id,
        second.media_id,
    }
    assert all(item.deleted_at is not None for item in bin_items)

    restored = service.restore_media(user, [first.media_id])
    assert restored.restored == (first.media_id,)
    assert service.list_media(user).items[0].media_id == first.media_id

    purged = service.purge_media(user, [second.media_id])
    assert purged.purged == (second.media_id,)
    with pytest.raises(MediaNotFound):
        service.get_content(user, second.media_id)

    service.delete_media(user, first.media_id)
    emptied = service.empty_recycle(user)
    assert emptied.purged == (first.media_id,)
    assert service.list_media(user, MediaQuery(deleted=True)).items == ()


def test_recycle_bin_keeps_tags_and_index_deleted_at(
    context: AppContext,
    user: UserId,
) -> None:
    service: MediaService = context.media_service
    media = service.upload(user, PNG_1X1, "tagged-bin.png")
    service.update_media(user, media.media_id, tags=["anatomy"])
    service.delete_media(user, media.media_id)

    assert service.list_tags(user) == ()
    bin_item = service.list_media(user, MediaQuery(deleted=True)).items[0]
    assert bin_item.tags == ("anatomy",)
    assert context.media_store.blob_root is not None
    index = (context.media_store.blob_root / "media-index.csv").read_text(
        encoding="utf-8"
    )
    assert "tagged-bin.png" in index
    assert "deleted_at" in index.splitlines()[0]


def test_media_tag_context_includes_live_notes_and_mentions(
    context: AppContext,
    user: UserId,
) -> None:
    service: MediaService = context.media_service
    first = service.upload(user, PNG_1X1, "heart_chambers.png")
    second = service.upload(user, JPEG_1X1, "other.jpg")
    content: ContentService = context.content_service
    content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=_deck_id(content, user),
            fields={
                "front": f"Ventricular filling ![heart](media:{first.media_id})",
                "back": f"See media:{second.media_id}",
            },
            tags=("cardiology",),
        ),
    )
    usage = ContentMediaUsageService(
        SqlContentUnitOfWorkFactory(context.session_factory)
    )

    notes = usage.tag_context(user, first.media_id, note_limit=5)

    assert len(notes) == 1
    assert notes[0].tags == ("cardiology",)
    assert notes[0].media_ids == frozenset({first.media_id, second.media_id})
    assert [mention.kind for mention in notes[0].mentions[:2]] == [
        "alt",
        "nearby",
    ]
    assert notes[0].mentions[0].text == "heart"
    assert usage.tag_context(user, first.media_id, note_limit=0) == ()
