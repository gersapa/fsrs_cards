"""UUID v7 note identifiers."""

from __future__ import annotations

from fsrs_cards_api.modules.content.identifiers import is_uuid7, uuid7


def test_uuid7_has_the_rfc_layout_and_is_monotonic() -> None:
    first = uuid7()
    second = uuid7()
    assert first.version == 7
    assert first.variant == "specified in RFC 4122"
    assert len(str(first)) == 36
    assert second > first
    assert is_uuid7(str(first)) is True


def test_is_uuid7_rejects_other_identifiers() -> None:
    assert is_uuid7("pharm-001") is False
    assert is_uuid7("not a uuid") is False
