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
from dataclasses import dataclass, field

from .errors import InvalidCsvRequest

DELIMITER_CANDIDATES: tuple[str, ...] = ("\t", ",", ";", "|", ":", " ")
DELIMITER_NAMES: dict[str, str] = {
    "\t": "Tab",
    ",": "Comma",
    ";": "Semicolon",
    "|": "Pipe",
    ":": "Colon",
    " ": "Space",
}
SAMPLE_BYTES = 8192
SAMPLE_RECORDS = 20
MAX_PREVIEW_ROWS = 5
MAX_FIELD_SIZE = 1_000_000

METADATA_LABELS = {
    "guid",
    "note_guid",
    "note guid",
    "tags",
    "priority",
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
class ParsedCsv:
    delimiter: str
    delimiter_guessed: bool
    has_header: bool
    column_count: int
    labels: tuple[str, ...]
    rows: tuple[CsvRow, ...]
    blank_count: int = 0
    warnings: tuple[str, ...] = field(default_factory=tuple)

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
    if delimiter in {'"', "\r", "\n"}:
        raise InvalidCsvRequest("delimiter cannot be a quote or a line break")
    return delimiter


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


def guess_delimiter(content: str) -> str:
    """Guess a separator from the first few records, preferring stable widths."""
    sample = _sample(content)
    best: tuple[float, int, int] | None = None
    best_delimiter = ","
    for preference, candidate in enumerate(DELIMITER_CANDIDATES):
        counts = _column_counts(sample, candidate)
        if not counts:
            continue
        modal, frequency = Counter(counts).most_common(1)[0]
        if modal <= 1:
            continue
        consistency = frequency / len(counts)
        if candidate in {" ", ":"} and consistency < 0.8:
            continue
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
    if not source.strip():
        raise InvalidCsvRequest("the file is empty")

    guessed = delimiter is None
    resolved_delimiter = (
        validate_delimiter(delimiter) if delimiter is not None else guess_delimiter(source)
    )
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
        resolved_has_header = detect_header(first_record, field_names)
    else:
        resolved_has_header = has_header

    if resolved_has_header:
        labels = first_record
        data_records = records[1:]
        column_count = len(first_record)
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

    warnings: list[str] = []
    if guessed:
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
    )


def column_label(labels: Sequence[str], index: int) -> str:
    if 0 <= index < len(labels):
        return labels[index].strip()
    return ""
