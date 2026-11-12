"""Unit tests for the media reference grammar."""

from __future__ import annotations

from uuid import UUID

from fsrs_cards_api.shared.media_references import (
    media_ids_in_fields,
    media_ids_in_text,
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
