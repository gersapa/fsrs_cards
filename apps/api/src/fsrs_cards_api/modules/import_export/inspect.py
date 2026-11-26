"""Read-only inspection of an import file (preview and format detection)."""

from __future__ import annotations

import json

from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.modules.content.service import ContentService

from .archive_import import ArchiveInspection
from .csv import inspect_csv
from .csv_parse import ParsedCsv
from .errors import (
    ImportValidationError,
    LegacyJsonFormat,
    RetiredNotesJsonFormat,
)
from .library_json import (
    FORMAT as LIBRARY_FORMAT,
)
from .library_json import (
    library_is_empty,
    parse_library_json,
    summarize_library_json,
)
from .schemas import (
    CsvColumnProfileOut,
    CsvColumnProfileValueOut,
    CsvHeaderOut,
    CsvInspectOut,
    FszInspectOut,
    FszSectionOut,
    ImportInspectOut,
    InspectColumnOut,
    InspectNotePreviewOut,
    LibraryJsonInspectOut,
    SplitSetOut,
    SplitSetPartOut,
)
from .set_manifest import SplitSet

RETIRED_NOTES_FORMAT = "fsrs-cards-notes"

# Column profiles let the panel preview one sample row per note type without
# uploading the file again. Only low-cardinality columns with short values are
# profiled: a front, GUID, or question_id column is never a note-type column.
MAX_PROFILE_VALUES = 31
MAX_PROFILE_SAMPLES = 5
MAX_PROFILE_DISTINCT = 200
MAX_PROFILE_COLUMNS = 32
MAX_PROFILE_VALUE_LENGTH = 120
NOTE_TYPE_LABELS = {"note type", "notetype", "note_type", "type name"}


def _json_format(content: str) -> str | None:
    stripped = content.lstrip()
    if not stripped.startswith("{"):
        return None
    try:
        payload = json.loads(content)
    except json.JSONDecodeError as exc:
        raise ImportValidationError(
            f"the file is not valid JSON: {exc.msg} at line {exc.lineno}"
        ) from exc
    if not isinstance(payload, dict):
        raise ImportValidationError("the JSON root must be an object")
    fmt = payload.get("format")
    if fmt is None and payload.get("format_version") == 1:
        raise LegacyJsonFormat()
    return fmt


def _csv_columns(parsed: ParsedCsv) -> list[InspectColumnOut]:
    columns: list[InspectColumnOut] = []
    for index, label in enumerate(parsed.labels):
        values = [
            row.cells[index].strip()
            for row in parsed.rows
            if index < len(row.cells) and row.cells[index].strip()
        ]
        samples: list[str] = []
        for value in values:
            if value not in samples:
                samples.append(value[:80])
            if len(samples) >= 3:
                break
        columns.append(
            InspectColumnOut(
                index=index,
                label=label.strip(),
                non_empty=len(values),
                samples=samples,
            )
        )
    return columns


def _csv_header(parsed: ParsedCsv) -> CsvHeaderOut | None:
    header = parsed.header
    if header is None:
        return None
    return CsvHeaderOut(
        separator=header.separator,
        separator_label=header.separator_label,
        note_type=header.note_type,
        deck=header.deck,
        tags=list(header.tags),
        columns=list(header.columns) if header.columns is not None else None,
        guid_column=header.guid_column,
        tags_column=header.tags_column,
        importance_column=header.importance_column,
        retention_column=header.retention_column,
        notetype_column=header.notetype_column,
        deck_column=header.deck_column,
        warnings=list(header.warnings),
    )


def _profile_column_order(parsed: ParsedCsv) -> list[int]:
    """Profile the hinted note-type column first, then label matches."""
    preferred: list[int] = []
    header = parsed.header
    hinted = header.notetype_column if header is not None else None
    if hinted is not None and 0 <= hinted < parsed.column_count:
        preferred.append(hinted)
    for index in range(parsed.column_count):
        if index in preferred:
            continue
        label = (
            parsed.labels[index].strip().casefold()
            if index < len(parsed.labels)
            else ""
        )
        if label in NOTE_TYPE_LABELS:
            preferred.append(index)
    return preferred + [
        index
        for index in range(parsed.column_count)
        if index not in preferred
    ]


def _column_profile(
    parsed: ParsedCsv, index: int
) -> CsvColumnProfileOut | None:
    counts: dict[str, int] = {}
    samples: dict[str, list[list[str]]] = {}
    distinct: set[str] = set()
    blank_count = 0
    for row in parsed.rows:
        value = row.cells[index].strip() if index < len(row.cells) else ""
        if not value:
            blank_count += 1
            continue
        if len(value) > MAX_PROFILE_VALUE_LENGTH:
            return None
        distinct.add(value)
        if len(distinct) > MAX_PROFILE_DISTINCT:
            return None
        if value in counts:
            counts[value] += 1
        elif len(counts) < MAX_PROFILE_VALUES:
            counts[value] = 1
            samples[value] = []
        else:
            continue
        bucket = samples.get(value)
        if bucket is not None and len(bucket) < MAX_PROFILE_SAMPLES:
            bucket.append(list(row.cells))
    if not distinct and blank_count == 0:
        return None
    # A truncated profile can only show one row per visible type anyway, so
    # keep the response small for columns with more values than the cap.
    sample_limit = (
        MAX_PROFILE_SAMPLES
        if len(distinct) <= MAX_PROFILE_VALUES
        else 1
    )
    return CsvColumnProfileOut(
        column=index,
        values=[
            CsvColumnProfileValueOut(
                value=value,
                count=counts[value],
                samples=samples[value][:sample_limit],
            )
            for value in counts
        ],
        total=len(distinct),
        truncated=len(distinct) > MAX_PROFILE_VALUES,
        blank_count=blank_count,
    )


def _csv_profiles(parsed: ParsedCsv) -> list[CsvColumnProfileOut]:
    profiles: list[CsvColumnProfileOut] = []
    for index in _profile_column_order(parsed):
        if len(profiles) >= MAX_PROFILE_COLUMNS:
            break
        profile = _column_profile(parsed, index)
        if profile is not None:
            profiles.append(profile)
    return profiles


def _csv_inspect(parsed: ParsedCsv) -> CsvInspectOut:
    return CsvInspectOut(
        delimiter=parsed.delimiter,
        delimiter_guessed=parsed.delimiter_guessed,
        has_header=parsed.has_header,
        column_count=parsed.column_count,
        columns=_csv_columns(parsed),
        preview=[list(row) for row in parsed.preview()],
        data_row_count=parsed.data_row_count,
        blank_row_count=parsed.blank_count,
        warnings=list(parsed.warnings),
        header=_csv_header(parsed),
        profiles=_csv_profiles(parsed),
    )


def split_set_out(value: SplitSet | None) -> SplitSetOut | None:
    if value is None:
        return None
    return SplitSetOut(
        set_id=value.set_id,
        archive_name=value.archive_name,
        part=value.part,
        part_count=value.part_count,
        parts=[
            SplitSetPartOut(
                name=entry.name,
                size=entry.size,
                sha256=entry.sha256,
                notes=entry.notes,
                cards=entry.cards,
                media_count=entry.media_count,
                media_bytes=entry.media_bytes,
            )
            for entry in value.parts
        ],
    )


def archive_inspect_out(
    inspection: ArchiveInspection,
    *,
    format: str = "fsz",
) -> FszInspectOut:
    manifest = inspection.manifest
    return FszInspectOut(
        format=format,  # type: ignore[arg-type]
        format_version=manifest.format_version,
        schema_version=manifest.schema_version,
        exported_at=manifest.exported_at,
        mode=manifest.mode,
        kind=manifest.kind,  # type: ignore[arg-type]
        scope=dict(manifest.scope) if manifest.scope is not None else None,
        counts=dict(manifest.counts),
        media_included=manifest.media_included,
        media_count=inspection.media_count,
        media_bytes=inspection.media_bytes,
        container_size=inspection.container_size,
        can_restore=inspection.can_restore,
        sections=[
            FszSectionOut(
                name=meta.name,
                part=meta.part,
                parts=meta.parts,
                records=meta.records,
                bytes=meta.bytes,
            )
            for meta in inspection.sections
        ],
        notes_preview=[
            InspectNotePreviewOut(
                note_type=item.get("note_type"),
                deck=item.get("deck"),
                first_field=item.get("first_field", ""),
                tags=list(item.get("tags") or []),
            )
            for item in inspection.notes_preview
        ],
        warnings=list(inspection.warnings),
        set=split_set_out(inspection.manifest.split_set),
    )


def inspect_import(
    content_service: ContentService,
    session_factory: sessionmaker[Session],
    user_id: UserId,
    *,
    content: str,
    note_type_key: str | None,
    delimiter: str | None,
    has_header: bool | None,
) -> ImportInspectOut:
    fmt = _json_format(content)
    if fmt == RETIRED_NOTES_FORMAT:
        raise RetiredNotesJsonFormat()
    if fmt == LIBRARY_FORMAT:
        payload = parse_library_json(content)
        summary = summarize_library_json(payload)
        with session_factory() as session:
            can_restore = library_is_empty(session, user_id)
        return LibraryJsonInspectOut(
            can_restore=can_restore,
            notes_preview=[
                InspectNotePreviewOut(
                    note_type=item.get("note_type"),
                    deck=item.get("deck"),
                    first_field=item.get("first_field", ""),
                    tags=list(item.get("tags") or []),
                )
                for item in summary.pop("notes_preview")
            ],
            **summary,
        )
    if fmt is not None:
        raise ImportValidationError(
            f"unsupported JSON format {fmt!r}; expected {LIBRARY_FORMAT!r}"
        )
    parsed = inspect_csv(
        content,
        content_service,
        user_id,
        note_type_key,
        delimiter=delimiter,
        has_header=has_header,
    )
    return _csv_inspect(parsed)
