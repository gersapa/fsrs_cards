"""Delimited-text parsing, separator guessing, and preview metadata.

Headers are labels only: this module never decides semantics from a column
name. The importer maps columns to note-type fields by ordinal.
"""

from __future__ import annotations

import csv
import io
import re
from collections import Counter
from collections.abc import Iterator, Sequence
from dataclasses import dataclass, field, replace

from .errors import InvalidCsvRequest
from .tag_list import parse_tag_list

DELIMITER_CANDIDATES: tuple[str, ...] = ("\t", "|")
DELIMITER_NAMES: dict[str, str] = {"\t": "Tab", "|": "Pipe"}
DEFAULT_DELIMITER = "\t"
SAMPLE_BYTES = 8192
SAMPLE_RECORDS = 20
MAX_PREVIEW_ROWS = 10
MAX_FIELD_SIZE = 1_000_000

METADATA_LABELS = {
    "guid",
    "note_guid",
    "note guid",
    "tags",
    "importance",
    "retention",
    "deck",
    "deck_path",
    "deck path",
    "note_type",
    "note type",
}


@dataclass(frozen=True, slots=True)
class CsvRow:
    record_number: int
    cells: tuple[str, ...]
    error: str | None = None


@dataclass(frozen=True, slots=True)
class CsvHeaderBlock:
    """Optional ``#key:value`` lines above the delimited table.

    The values are hints for the import UI. They never decide the import on
    their own; the request still carries explicit column indices.
    """

    separator: str | None = None
    separator_label: str | None = None
    note_type: str | None = None
    deck: str | None = None
    tags: tuple[str, ...] = ()
    columns: tuple[str, ...] | None = None
    columns_raw: str | None = None
    guid_column: int | None = None
    tags_column: int | None = None
    importance_column: int | None = None
    retention_column: int | None = None
    notetype_column: int | None = None
    deck_column: int | None = None
    html: bool | None = None
    warnings: tuple[str, ...] = field(default_factory=tuple)


@dataclass(frozen=True, slots=True)
class ParsedCsv:
    delimiter: str
    delimiter_guessed: bool
    has_header: bool
    column_count: int
    labels: tuple[str, ...]
    rows: tuple[CsvRow, ...]
    blank_count: int = 0
    warnings: tuple[str, ...] = field(default_factory=tuple)
    header: CsvHeaderBlock | None = None

    @property
    def data_row_count(self) -> int:
        return len(self.rows)

    def preview(self, limit: int = MAX_PREVIEW_ROWS) -> tuple[tuple[str, ...], ...]:
        return tuple(
            row.cells
            for row in self.rows[:limit]
        )


def strip_bom(content: str) -> str:
    return content[1:] if content.startswith("﻿") else content


def validate_delimiter(delimiter: str) -> str:
    if len(delimiter) != 1:
        raise InvalidCsvRequest("delimiter must be a single character")
    if delimiter not in DELIMITER_NAMES:
        raise InvalidCsvRequest("delimiter must be Tab or Pipe")
    return delimiter


def delimiter_label(delimiter: str) -> str:
    return DELIMITER_NAMES.get(delimiter, delimiter)


_HEADER_LINE = re.compile(r"^#\s*([A-Za-z][A-Za-z ]*?)\s*:\s*(.*)$")
_HEADER_SEPARATOR_NAMES = {"tab": "\t", "pipe": "|"}
_SPECIAL_COLUMN_KEYS = (
    "guid column",
    "tags column",
    "importance column",
    "retention column",
)


def _resolve_header_separator(value: str) -> tuple[str, str] | None:
    raw = value.strip()
    if not raw:
        return None
    if len(raw) == 1:
        try:
            return validate_delimiter(raw), raw
        except InvalidCsvRequest:
            return None
    name = raw.casefold()
    delimiter = _HEADER_SEPARATOR_NAMES.get(name)
    if delimiter is None:
        return None
    return delimiter, raw


def _header_column(value: str) -> int | None:
    raw = value.strip()
    if not raw.isdigit():
        return None
    number = int(raw)
    return number - 1 if number >= 1 else None


def parse_header_block(content: str) -> tuple[CsvHeaderBlock | None, str]:
    """Strip leading ``#key:value`` lines and return their hints.

    Leading ``#`` lines are metadata or comments, following Anki's text-file
    convention. Parsing stops at the first line that does not start with
    ``#``. A file whose first data cell starts with ``#`` must quote or
    otherwise avoid that first-character collision.
    """
    source = strip_bom(content)
    lines = source.splitlines(keepends=True)
    header_lines: list[tuple[str, str]] = []
    index = 0
    saw_header_line = False
    while index < len(lines) and lines[index].startswith("#"):
        saw_header_line = True
        line = lines[index]
        match = _HEADER_LINE.match(line.rstrip("\r\n"))
        if match is not None:
            header_lines.append(
                (match.group(1).strip().casefold(), match.group(2))
            )
        index += 1
    remainder = "".join(lines[index:])
    if not saw_header_line:
        return None, source
    if not header_lines:
        return None, remainder

    separator: str | None = None
    separator_label: str | None = None
    note_type: str | None = None
    deck: str | None = None
    tags: tuple[str, ...] = ()
    columns_raw: str | None = None
    html: bool | None = None
    special: dict[str, int] = {}
    warnings: list[str] = []
    for key, value in header_lines:
        if key == "separator":
            resolved = _resolve_header_separator(value)
            if resolved is None:
                warnings.append(
                    f"Unsupported #separator value {value.strip()!r}; only "
                    "Tab and Pipe are accepted, so the separator was guessed."
                )
            else:
                separator, separator_label = resolved
        elif key == "notetype":
            note_type = value.strip() or None
        elif key == "deck":
            deck = value.strip() or None
        elif key == "tags":
            tags = parse_tag_list(value)
        elif key == "columns":
            columns_raw = value
        elif key in _SPECIAL_COLUMN_KEYS:
            column = _header_column(value)
            if column is None:
                warnings.append(
                    f"#{key} needs a 1-based column number; ignored."
                )
            else:
                special[key] = column
        elif key in {"notetype column", "deck column"}:
            column = _header_column(value)
            if column is None:
                warnings.append(
                    f"#{key} needs a 1-based column number; ignored."
                )
            else:
                special[key] = column
        elif key == "html":
            flag = value.strip().casefold()
            if flag in {"1", "true", "yes", "on"}:
                html = True
            elif flag in {"0", "false", "no", "off"}:
                html = False
            else:
                warnings.append(
                    f"#html needs a boolean value; got {value.strip()!r}."
                )
        elif key in {"tag separator", "tags separator", "tag_separator"}:
            warnings.append(
                "#tag separator is no longer used; tag lists are always "
                "comma-separated, with quotes around a tag that contains a "
                "comma or quote."
            )
        else:
            warnings.append(f"Unknown header #{key} was ignored.")

    used: dict[int, str] = {}
    for key in (
        "guid column",
        "tags column",
        "importance column",
        "retention column",
        "notetype column",
        "deck column",
    ):
        column = special.get(key)
        if column is None:
            continue
        if column in used:
            warnings.append(
                f"#{key} and #{used[column]} both point at column {column + 1}."
            )
        used[column] = key

    return (
        CsvHeaderBlock(
            separator=separator,
            separator_label=separator_label,
            note_type=note_type,
            deck=deck,
            tags=tags,
            columns_raw=columns_raw,
            guid_column=special.get("guid column"),
            tags_column=special.get("tags column"),
            importance_column=special.get("importance column"),
            retention_column=special.get("retention column"),
            notetype_column=special.get("notetype column"),
            deck_column=special.get("deck column"),
            html=html,
            warnings=tuple(warnings),
        ),
        remainder,
    )


def _header_columns(raw: str, delimiter: str) -> tuple[str, ...]:
    try:
        reader = csv.reader(
            [raw],
            delimiter=delimiter,
            quotechar='"',
            doublequote=True,
            strict=False,
        )
        return tuple(next(reader))
    except (csv.Error, StopIteration):
        return tuple(part.strip() for part in raw.split(delimiter))


def _sample(content: str) -> str:
    sample = content[:SAMPLE_BYTES]
    # Prefer a complete record boundary so a guess is not skewed by a
    # half-parsed quoted field.
    cutoff = max(sample.rfind("\n"), sample.rfind("\r"))
    if cutoff > 0:
        return sample[: cutoff + 1]
    return sample


def _column_counts(content: str, delimiter: str) -> list[int]:
    counts: list[int] = []
    try:
        reader = csv.reader(
            io.StringIO(content, newline=""),
            delimiter=delimiter,
            quotechar='"',
            doublequote=True,
            strict=False,
        )
        for index, record in enumerate(reader):
            if index >= SAMPLE_RECORDS:
                break
            if not record or all(cell == "" for cell in record):
                continue
            counts.append(len(record))
    except csv.Error:
        return []
    return counts


def guess_delimiter(content: str) -> str | None:
    """Guess Tab or Pipe from the first few records, preferring stable widths.

    Returns ``None`` when neither candidate produces more than one column; the
    caller then falls back to Tab and explains why.
    """
    sample = _sample(content)
    best: tuple[float, int, int] | None = None
    best_delimiter: str | None = None
    for preference, candidate in enumerate(DELIMITER_CANDIDATES):
        counts = _column_counts(sample, candidate)
        if not counts:
            continue
        modal, frequency = Counter(counts).most_common(1)[0]
        if modal <= 1:
            continue
        consistency = frequency / len(counts)
        score = (consistency, min(modal, 10), -preference)
        if best is None or score > best:
            best = score
            best_delimiter = candidate
    return best_delimiter


def _normalize_label(value: str) -> str:
    return re.sub(r"\s+", " ", value.strip()).casefold()


def detect_header(
    first_record: Sequence[str],
    field_names: Sequence[str] = (),
) -> bool:
    labels = [_normalize_label(cell) for cell in first_record]
    if not labels or all(label == "" for label in labels):
        return False
    known = {_normalize_label(name) for name in field_names} | METADATA_LABELS
    if any(label in known for label in labels if label):
        return True
    if field_names:
        # With a known note type, only labels that actually match a field or
        # metadata name count as a header. Word-like data must not be dropped.
        return False
    # A row whose non-empty cells are all short, word-like labels is very
    # likely a header when no note type has been chosen yet.
    non_empty = [label for label in labels if label]
    if len(non_empty) < max(2, len(labels) // 2):
        return False
    return all(
        len(label) <= 40
        and not re.search(r"[.!?]\s", label)
        and not any(character.isdigit() for character in label)
        for label in non_empty
    )


def _reader(content: str, delimiter: str) -> Iterator[list[str]]:
    return csv.reader(
        io.StringIO(content, newline=""),
        delimiter=delimiter,
        quotechar='"',
        doublequote=True,
        strict=False,
    )


def parse_csv(
    content: str,
    *,
    delimiter: str | None,
    has_header: bool | None,
    field_names: Sequence[str] = (),
) -> ParsedCsv:
    source = strip_bom(content)
    header, source = parse_header_block(source)
    if not source.strip():
        raise InvalidCsvRequest("the file is empty")

    guessed = False
    fell_back = False
    if delimiter is not None:
        resolved_delimiter = validate_delimiter(delimiter)
    elif header is not None and header.separator is not None:
        resolved_delimiter = header.separator
    else:
        guessed_delimiter = guess_delimiter(source)
        guessed = True
        if guessed_delimiter is None:
            resolved_delimiter = DEFAULT_DELIMITER
            fell_back = True
        else:
            resolved_delimiter = guessed_delimiter

    header_warnings: list[str] = (
        list(header.warnings) if header is not None else []
    )
    if (
        header is not None
        and header.separator is not None
        and delimiter is not None
        and delimiter != header.separator
    ):
        header_warnings.append(
            "The file's #separator was ignored because a separator was chosen."
        )

    columns: tuple[str, ...] | None = None
    if header is not None and header.columns_raw is not None:
        columns = _header_columns(header.columns_raw, resolved_delimiter)
        header = replace(header, columns=columns)

    try:
        csv.field_size_limit(MAX_FIELD_SIZE)
    except (OverflowError, ValueError):  # pragma: no cover - platform guard
        pass

    reader = _reader(source, resolved_delimiter)
    records: list[tuple[int, tuple[str, ...]]] = []
    blank_count = 0
    try:
        for index, record in enumerate(reader, start=1):
            # csv.reader yields list[str] records.
            if not record or all(cell == "" for cell in record):
                blank_count += 1
                continue
            records.append((index, tuple(record)))
    except csv.Error as exc:
        raise InvalidCsvRequest(f"the file could not be parsed as CSV: {exc}") from exc

    if not records:
        raise InvalidCsvRequest("the file has no data rows")

    first_record = records[0][1]
    if has_header is None:
        resolved_has_header = (
            False if columns is not None else detect_header(first_record, field_names)
        )
    else:
        resolved_has_header = has_header

    if resolved_has_header:
        labels = first_record
        data_records = records[1:]
        column_count = len(first_record)
        if columns is not None and tuple(columns) != tuple(first_record):
            header_warnings.append(
                "The #columns header differs from the first row; the first row was used."
            )
    elif columns is not None:
        labels = columns
        data_records = records
        column_count = len(columns)
        if len(first_record) != column_count:
            header_warnings.append(
                f"The #columns header has {column_count} columns but the first "
                f"data row has {len(first_record)}."
            )
    else:
        labels = tuple("" for _ in first_record)
        data_records = records
        column_count = len(first_record)

    if column_count == 0:
        raise InvalidCsvRequest("the file has no columns")

    rows: list[CsvRow] = []
    for record_number, cells in data_records:
        error: str | None = None
        if len(cells) > column_count:
            error = (
                f"row has {len(cells)} columns but the file has {column_count}"
            )
        padded = tuple(cells) + tuple("" for _ in range(column_count - len(cells)))
        rows.append(
            CsvRow(
                record_number=record_number,
                cells=padded[:column_count],
                error=error,
            )
        )

    warnings: list[str] = list(header_warnings)
    if fell_back:
        warnings.append(
            "No Tab or Pipe separator was detected; the file was read as "
            "Tab-delimited."
        )
        first_line = source.splitlines()[0] if source.splitlines() else ""
        if column_count == 1 and any(
            candidate in first_line for candidate in (",", ";", ":")
        ):
            warnings.append(
                "This file appears to use commas, semicolons, or colons as "
                "separators. Only Tab and Pipe are supported now; convert the "
                "file to Tab or Pipe."
            )
    elif guessed:
        warnings.append(
            f"separator guessed as {DELIMITER_NAMES.get(resolved_delimiter, resolved_delimiter)}"
        )
    overlong = sum(1 for row in rows if row.error)
    if overlong:
        warnings.append(f"{overlong} row(s) have too many columns")

    return ParsedCsv(
        delimiter=resolved_delimiter,
        delimiter_guessed=guessed,
        has_header=resolved_has_header,
        column_count=column_count,
        labels=labels,
        rows=tuple(rows),
        blank_count=blank_count,
        warnings=tuple(warnings),
        header=header,
    )


def column_label(labels: Sequence[str], index: int) -> str:
    if 0 <= index < len(labels):
        return labels[index].strip()
    return ""
