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


def test_header_block_sets_separator_and_special_columns() -> None:
    parsed = parse_csv(
        "\n".join(
            [
                "#separator:Comma",
                "#notetype:Basic",
                "#deck:Medicine::Cardiology",
                "#tags:imported;2026-11-18",
                "#guid column:1",
                "#tags column:4",
                "#priority column:5",
                "#retention column:6",
                "note_guid,front,back,tags,priority,retention",
                "abc,What is 2+2?,4,math,3,90%",
            ]
        )
        + "\n",
        delimiter=None,
        has_header=None,
        field_names=("front", "back"),
    )
    assert parsed.delimiter == ","
    assert parsed.has_header is True
    assert parsed.labels == (
        "note_guid",
        "front",
        "back",
        "tags",
        "priority",
        "retention",
    )
    assert parsed.data_row_count == 1
    assert parsed.header is not None
    assert parsed.header.note_type == "Basic"
    assert parsed.header.deck == "Medicine::Cardiology"
    assert parsed.header.tags == ("imported", "2026-11-18")
    assert parsed.header.guid_column == 0
    assert parsed.header.tags_column == 3
    assert parsed.header.priority_column == 4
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


def test_special_columns_and_html_headers_are_supported() -> None:
    parsed = parse_csv(
        "#notetype column:1\n#deck column:2\n#html:true\n"
        "#tag separator:Whitespace\n#mystery:value\n"
        "front,back\na,b\n",
        delimiter=None,
        has_header=None,
        field_names=("front", "back"),
    )
    assert parsed.header is not None
    assert parsed.header.notetype_column == 0
    assert parsed.header.deck_column == 1
    assert parsed.header.html is True
    assert parsed.header.tag_separator == "whitespace"
    assert not any("not supported" in item for item in parsed.header.warnings)
    assert any("Unknown header" in item for item in parsed.header.warnings)


def test_preview_supports_the_ten_row_overflow() -> None:
    rows = "\n".join(f"q{index},a{index}" for index in range(12))
    parsed = parse_csv(
        f"front,back\n{rows}\n",
        delimiter=",",
        has_header=True,
        field_names=("front", "back"),
    )
    assert len(parsed.preview()) == 5
    assert len(parsed.preview(10)) == 10
