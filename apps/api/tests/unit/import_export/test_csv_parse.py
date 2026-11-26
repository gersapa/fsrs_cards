"""Delimited-text header detection and parsing."""

from __future__ import annotations

import pytest

from fsrs_cards_api.modules.import_export.csv_parse import (
    detect_header,
    guess_delimiter,
    parse_csv,
)
from fsrs_cards_api.modules.import_export.errors import InvalidCsvRequest


def test_header_requires_a_field_or_metadata_match_with_a_known_type() -> None:
    assert detect_header(["front", "back"], ("front", "back")) is True
    assert detect_header(["bonjour", "hello"], ("front", "back")) is False
    assert detect_header(["tags", "priority"], ("front", "back")) is True


def test_headerless_rows_are_not_dropped() -> None:
    parsed = parse_csv(
        "bonjour\thello\nmerci\tthank you\n",
        delimiter="\t",
        has_header=None,
        field_names=("front", "back"),
    )
    assert parsed.has_header is False
    assert parsed.data_row_count == 2
    assert parsed.rows[0].cells == ("bonjour", "hello")


def test_header_block_sets_separator_and_special_columns() -> None:
    parsed = parse_csv(
        "\n".join(
            [
                "#separator:Tab",
                "#notetype:Basic",
                "#deck:Medicine::Cardiology",
                '#tags:imported, "a, b"',
                "#guid column:1",
                "#tags column:4",
                "#importance column:5",
                "#retention column:6",
                "note_guid\tfront\tback\ttags\timportance\tretention",
                "abc\tWhat is 2+2?\t4\tmath\tb\t90%",
            ]
        )
        + "\n",
        delimiter=None,
        has_header=None,
        field_names=("front", "back"),
    )
    assert parsed.delimiter == "\t"
    assert parsed.has_header is True
    assert parsed.labels == (
        "note_guid",
        "front",
        "back",
        "tags",
        "importance",
        "retention",
    )
    assert parsed.data_row_count == 1
    assert parsed.header is not None
    assert parsed.header.note_type == "Basic"
    assert parsed.header.deck == "Medicine::Cardiology"
    assert parsed.header.tags == ("imported", "a, b")
    assert parsed.header.guid_column == 0
    assert parsed.header.tags_column == 3
    assert parsed.header.importance_column == 4
    assert parsed.header.retention_column == 5


def test_columns_header_is_a_header_alias() -> None:
    parsed = parse_csv(
        "#separator:Tab\n#columns:front\tback\nhello\tworld\n",
        delimiter=None,
        has_header=None,
        field_names=("front", "back"),
    )
    assert parsed.delimiter == "\t"
    assert parsed.has_header is False
    assert parsed.labels == ("front", "back")
    assert parsed.data_row_count == 1
    assert parsed.rows[0].cells == ("hello", "world")
    assert parsed.header is not None
    assert parsed.header.columns == ("front", "back")


def test_pipe_is_supported() -> None:
    parsed = parse_csv(
        "#separator:Pipe\nfront|back\nhello|world\n",
        delimiter=None,
        has_header=None,
        field_names=("front", "back"),
    )
    assert parsed.delimiter == "|"
    assert parsed.rows[0].cells == ("hello", "world")


def test_special_columns_and_html_headers_are_supported() -> None:
    parsed = parse_csv(
        "#notetype column:1\n#deck column:2\n#html:true\n"
        "#tag separator:Whitespace\n#mystery:value\n"
        "front\tback\na\tb\n",
        delimiter=None,
        has_header=None,
        field_names=("front", "back"),
    )
    assert parsed.header is not None
    assert parsed.header.notetype_column == 0
    assert parsed.header.deck_column == 1
    assert parsed.header.html is True
    assert any("no longer used" in item for item in parsed.header.warnings)
    assert any("Unknown header" in item for item in parsed.header.warnings)


def test_preview_supports_the_ten_row_overflow() -> None:
    rows = "\n".join(f"q{index}\ta{index}" for index in range(12))
    parsed = parse_csv(
        f"front\tback\n{rows}\n",
        delimiter="\t",
        has_header=True,
        field_names=("front", "back"),
    )
    assert len(parsed.preview()) == 10
    assert len(parsed.preview(5)) == 5


@pytest.mark.parametrize("delimiter", [",", ";", ":", " "])
def test_rejects_unsupported_delimiters(delimiter: str) -> None:
    with pytest.raises(InvalidCsvRequest, match="Tab or Pipe"):
        parse_csv(
            "front\tback\na\tb\n",
            delimiter=delimiter,
            has_header=None,
            field_names=("front", "back"),
        )


def test_guesses_tab_and_pipe() -> None:
    assert guess_delimiter("front\tback\nhello\tworld\n") == "\t"
    assert guess_delimiter("front|back\nhello|world\n") == "|"


def test_guess_returns_none_without_a_supported_separator() -> None:
    assert guess_delimiter("front,back\nhello,world\n") is None


def test_falls_back_to_tab_with_a_warning() -> None:
    parsed = parse_csv(
        "hello,world\ngoodbye,moon\n",
        delimiter=None,
        has_header=False,
        field_names=("front", "back"),
    )
    assert parsed.delimiter == "\t"
    assert parsed.delimiter_guessed is True
    assert parsed.data_row_count == 2
    assert any("No Tab or Pipe separator" in item for item in parsed.warnings)
    assert any("appears to use commas" in item for item in parsed.warnings)


def test_unsupported_header_separator_warns_and_guesses() -> None:
    parsed = parse_csv(
        "#separator:Comma\nfront\tback\nhello\tworld\n",
        delimiter=None,
        has_header=None,
        field_names=("front", "back"),
    )
    assert parsed.delimiter == "\t"
    assert parsed.header is not None
    assert any(
        "Unsupported #separator" in item for item in parsed.header.warnings
    )
