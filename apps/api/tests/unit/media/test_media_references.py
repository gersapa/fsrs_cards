"""Unit tests for the media reference grammar."""

from __future__ import annotations

from uuid import UUID

from fsrs_cards_api.shared.media_references import (
    media_ids_in_fields,
    media_ids_in_text,
    media_mentions_in_fields,
)

FIRST = UUID("018f0000-0000-7000-8000-000000000001")
SECOND = UUID("018f0000-0000-7000-8000-000000000002")


def test_markdown_and_html_references_are_found() -> None:
    text = (
        f"![one](media:{FIRST}) and "
        f'<img src="media:{SECOND}"> and media:{FIRST} and '
        f"[linked text](media:{SECOND})"
    )
    assert media_ids_in_text(text) == {FIRST, SECOND}


def test_uppercase_and_non_uuid_are_handled() -> None:
    upper = str(FIRST).upper()
    assert media_ids_in_text(f"media:{upper}") == {FIRST}
    assert media_ids_in_text("media:not-a-uuid") == set()
    assert media_ids_in_text("xmedia:018f0000-0000-7000-8000-000000000001") == set()


def test_field_envelope_and_bare_mapping() -> None:
    envelope = {
        "schema_version": 1,
        "values": {
            "front": f"![a](media:{FIRST})",
            "back": f"media:{FIRST} and media:{SECOND}",
            "extra": "",
        },
    }
    assert media_ids_in_fields(envelope) == {FIRST, SECOND}
    assert media_ids_in_fields({"front": f"media:{SECOND}"}) == {SECOND}
    assert media_ids_in_fields(None) == set()


def test_media_mentions_include_alt_link_and_nearby_text() -> None:
    fields = {
        "values": {
            "front": (
                f"The heart pumps blood. ![heart chambers](media:{FIRST}) "
                f"and [the diagram](media:{FIRST})."
            ),
            "back": f"![other](media:{SECOND}) media:{FIRST}",
            "extra": "",
        }
    }

    mentions = media_mentions_in_fields(fields, FIRST)

    assert [
        (mention.kind, mention.text)
        for mention in mentions
        if mention.kind in ("alt", "link")
    ] == [
        ("alt", "heart chambers"),
        ("link", "the diagram"),
    ]
    assert any(mention.kind == "nearby" for mention in mentions)
    assert any("heart pumps blood" in mention.text for mention in mentions)


def test_media_mentions_are_deduped_capped_and_id_scoped() -> None:
    fields = {
        "front": f"![heart](media:{FIRST})",
        "back": f"![heart](media:{FIRST}) media:{SECOND}",
    }
    mentions = media_mentions_in_fields(fields, FIRST)

    assert sum(mention.kind == "alt" for mention in mentions) == 1
    assert [
        mention
        for mention in media_mentions_in_fields(fields, SECOND)
        if mention.kind != "nearby"
    ] == []
    assert media_mentions_in_fields(fields, FIRST, max_mentions=0) == ()


def test_media_mentions_tolerate_malformed_and_title_links() -> None:
    fields = {
        "front": (
            f'![alt](media:{FIRST} "title") '
            f"[label](media:{FIRST} 'title') "
            f"![broken](media:{SECOND})"
        )
    }

    mentions = media_mentions_in_fields(fields, FIRST)

    assert {mention.kind for mention in mentions} == {"alt", "link", "nearby"}
    assert all("broken" not in mention.text for mention in mentions if mention.kind == "alt")
