"""Delimited-text header detection and parsing."""

from __future__ import annotations

from fsrs_cards_api.modules.import_export.csv_parse import detect_header, parse_csv


def test_header_requires_a_field_or_metadata_match_with_a_known_type() -> None:
    assert detect_header(["front", "back"], ("front", "back")) is True
    assert detect_header(["bonjour", "hello"], ("front", "back")) is False
    assert detect_header(["tags", "priority"], ("front", "back")) is True


def test_headerless_rows_are_not_dropped() -> None:
    parsed = parse_csv(
        "bonjour,hello\nmerci,thank you\n",
        delimiter=",",
        has_header=None,
        field_names=("front", "back"),
    )
    assert parsed.has_header is False
    assert parsed.data_row_count == 2
    assert parsed.rows[0].cells == ("bonjour", "hello")
