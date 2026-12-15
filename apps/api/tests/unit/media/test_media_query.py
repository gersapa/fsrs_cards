"""Pure Media Library filtering, sorting, and paging."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.media.models import MediaMetadata, media_kind
from fsrs_cards_api.modules.media.query import (
    MediaQuery,
    matching_media,
    select_media_page,
)

USER = UserId(uuid4())
START = datetime(2026, 11, 9, 10, 0, tzinfo=UTC)


def _row(
    name: str,
    *,
    size: int = 100,
    width: int = 1,
    height: int = 1,
    mime: str = "image/png",
    offset: int = 0,
) -> MediaMetadata:
    return MediaMetadata(
        media_id=uuid4(),
        user_id=USER,
        sha256=name.ljust(64, "0")[:64],
        mime_type=mime,
        original_name=name,
        byte_size=size,
        width=width,
        height=height,
        created_at=START + timedelta(seconds=offset),
    )


ROWS = [
    _row("Zebra.png", size=300, width=30, height=20, offset=1),
    _row("alpha.png", size=100, width=5, height=5, offset=3),
    _row("Beta.mp3", size=200, width=20, height=10, mime="audio/mpeg", offset=2),
]
COUNTS = {ROWS[0].media_id: 2, ROWS[1].media_id: 0, ROWS[2].media_id: 1}


def test_kind_is_derived_from_mime() -> None:
    assert media_kind("image/png") == "image"
    assert media_kind("audio/mpeg") == "audio"
    assert media_kind("video/mp4") == "video"
    assert media_kind("application/pdf") == "other"


def test_defaults_to_newest_first() -> None:
    result = select_media_page(ROWS, COUNTS, MediaQuery())
    assert [item.original_name for item in result.items] == [
        "alpha.png",
        "Beta.mp3",
        "Zebra.png",
    ]
    assert result.total == 3
    assert result.total_bytes == 600
    assert result.offset == 0
    assert result.limit == 50


def test_filters_by_kind_usage_and_name() -> None:
    images = select_media_page(ROWS, COUNTS, MediaQuery(kind="image"))
    assert {item.original_name for item in images.items} == {
        "Zebra.png",
        "alpha.png",
    }

    unused = select_media_page(ROWS, COUNTS, MediaQuery(usage="unused"))
    assert [item.original_name for item in unused.items] == ["alpha.png"]

    used = select_media_page(ROWS, COUNTS, MediaQuery(usage="used"))
    assert {item.original_name for item in used.items} == {"Zebra.png", "Beta.mp3"}

    searched = select_media_page(ROWS, COUNTS, MediaQuery(q="  ALP  "))
    assert [item.original_name for item in searched.items] == ["alpha.png"]

    by_code = select_media_page(
        ROWS, COUNTS, MediaQuery(q=f"  {str(ROWS[1].media_id).upper()}  ")
    )
    assert [item.original_name for item in by_code.items] == ["alpha.png"]

    by_code_prefix = matching_media(
        ROWS, COUNTS, q=str(ROWS[2].media_id)[:8]
    )
    assert [item.original_name for item in by_code_prefix] == ["Beta.mp3"]


def test_sorts_by_each_key_and_direction() -> None:
    by_name = select_media_page(
        ROWS, COUNTS, MediaQuery(sort="name", direction="asc")
    )
    assert [item.original_name for item in by_name.items] == [
        "alpha.png",
        "Beta.mp3",
        "Zebra.png",
    ]

    by_size = select_media_page(
        ROWS, COUNTS, MediaQuery(sort="size", direction="desc")
    )
    assert [item.original_name for item in by_size.items] == [
        "Zebra.png",
        "Beta.mp3",
        "alpha.png",
    ]

    by_usage = select_media_page(
        ROWS, COUNTS, MediaQuery(sort="usage", direction="desc")
    )
    assert [item.original_name for item in by_usage.items] == [
        "Zebra.png",
        "Beta.mp3",
        "alpha.png",
    ]

    by_area = select_media_page(
        ROWS, COUNTS, MediaQuery(sort="dimensions", direction="desc")
    )
    assert [item.original_name for item in by_area.items] == [
        "Zebra.png",
        "Beta.mp3",
        "alpha.png",
    ]


def test_tie_break_stays_ascending_when_direction_is_desc() -> None:
    first = _row("same.png", offset=0)
    second = _row("same.png", offset=1)
    result = select_media_page(
        [second, first],
        {},
        MediaQuery(sort="size", direction="desc"),
    )
    assert [item.media_id for item in result.items] == [
        min(first.media_id, second.media_id),
        max(first.media_id, second.media_id),
    ]


def test_paging_is_applied_after_sorting_without_duplicates() -> None:
    rows = [_row(f"item-{index}.png", offset=index) for index in range(6)]
    seen: list[UUID] = []
    for offset in (0, 2, 4):
        page = select_media_page(
            rows,
            {},
            MediaQuery(limit=2, offset=offset),
        )
        assert page.total == 6
        seen.extend(item.media_id for item in page.items)
    assert len(seen) == 6
    assert len(set(seen)) == 6


def test_totals_unused_and_kind_counts_use_different_scopes() -> None:
    result = select_media_page(
        ROWS,
        COUNTS,
        MediaQuery(kind="image", usage="used"),
    )
    assert result.total == 1
    assert result.total_bytes == 300
    # kind_counts ignores the kind filter but keeps usage=used.
    assert result.kind_counts.all == 2
    assert result.kind_counts.image == 1
    # unused_count ignores the usage filter but keeps kind=image.
    assert result.unused_count == 1


def test_matching_media_ignores_usage_and_paging() -> None:
    rows = matching_media(ROWS, COUNTS, kind="all", q="a")
    assert {item.original_name for item in rows} == {
        "Zebra.png",
        "alpha.png",
        "Beta.mp3",
    }
    images = matching_media(ROWS, COUNTS, kind="image", q="")
    assert {item.original_name for item in images} == {"Zebra.png", "alpha.png"}


TAGS = {
    ROWS[0].media_id: ("stripes", "zebra"),
    ROWS[1].media_id: ("alpha", "zebra"),
    ROWS[2].media_id: (),
}


def test_filters_by_all_selected_tags() -> None:
    zebra = select_media_page(
        ROWS,
        COUNTS,
        MediaQuery(tags=("zebra",)),
        TAGS,
    )
    assert {item.original_name for item in zebra.items} == {"Zebra.png", "alpha.png"}

    both = select_media_page(
        ROWS,
        COUNTS,
        MediaQuery(tags=("alpha", "zebra")),
        TAGS,
    )
    assert [item.original_name for item in both.items] == ["alpha.png"]


def test_search_matches_names_or_tags() -> None:
    # "zeb" matches Zebra.png by name and alpha.png by its "zebra" tag.
    by_name = select_media_page(ROWS, COUNTS, MediaQuery(q="zeb"), TAGS)
    assert {item.original_name for item in by_name.items} == {
        "Zebra.png",
        "alpha.png",
    }

    by_tag = select_media_page(ROWS, COUNTS, MediaQuery(q="stri"), TAGS)
    assert [item.original_name for item in by_tag.items] == ["Zebra.png"]


def test_tag_counts_ignore_the_selected_tags_but_follow_other_filters() -> None:
    result = select_media_page(
        ROWS,
        COUNTS,
        MediaQuery(tags=("zebra",), kind="image"),
        TAGS,
    )
    # The counts ignore the selected "zebra" tag but follow kind=image.
    assert [(item.tag, item.count) for item in result.tag_counts] == [
        ("alpha", 1),
        ("stripes", 1),
        ("zebra", 2),
    ]
    assert result.kind_counts.all == 2
    assert result.unused_count == 1


def test_matching_media_accepts_tag_filters() -> None:
    rows = matching_media(
        ROWS,
        COUNTS,
        kind="image",
        q="",
        tags=("zebra",),
        tag_map=TAGS,
    )
    assert {item.original_name for item in rows} == {"Zebra.png", "alpha.png"}
