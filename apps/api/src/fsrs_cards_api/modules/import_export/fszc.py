"""FSZC container import: a ZIP with JSON records and their media.

The container is transport only. It is never stored as a media blob or a
backup; media entries go through the normal content-addressed media store so
identical bytes are deduplicated per user.
"""

from __future__ import annotations

import hashlib
import re
import zipfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from pathlib import PurePosixPath
from typing import Any, BinaryIO
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.errors import InvalidNote, InvalidNoteType
from fsrs_cards_api.modules.content.importance import validate_tier
from fsrs_cards_api.modules.content.note_tags import normalize_note_tags
from fsrs_cards_api.modules.content.note_type_definition import (
    NoteTypeDefinition,
    note_type_definition,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.content.validation import validate_note_fields
from fsrs_cards_api.modules.media.errors import (
    InvalidMedia,
    UnsupportedMediaType,
)
from fsrs_cards_api.modules.media.models import MediaIngestItem
from fsrs_cards_api.modules.media.probe import (
    MAX_UPLOAD_BYTES,
    probe_media,
    size_limit_for,
)
from fsrs_cards_api.modules.media.service import MediaService

from . import zip_guard
from .errors import (
    ContainerFormatError,
    ContainerTooLarge,
    UnsupportedContainerVersion,
)
from .note_type import (
    decode_note_type_document,
    parse_note_type_document,
)
from .notes import (
    MAX_ERRORS,
    ImportIssue,
    ImportReport,
    IncomingNote,
    NoteImportOptions,
    import_notes,
)
from .progress import ProgressReporter
from .set_manifest import SplitSet, parse_set_block

FSZC_FORMAT = "fsrs-cards-container"
FSZC_FORMAT_VERSION = 3
# v2 records carry the retired card priority; it is read and reset to tier c.
MIN_FSZC_FORMAT_VERSION = 2

MAX_CONTAINER_BYTES = 4_000_000_000
MAX_UNCOMPRESSED_BYTES = 6 * 1024 * 1024 * 1024
MAX_ENTRIES = 20_000
MAX_RECORDS = 10_000
MAX_MANIFEST_BYTES = 1024 * 1024
MAX_RECORD_JSON_BYTES = 1024 * 1024
MAX_NOTE_TYPE_BYTES = 4 * 1024 * 1024
MAX_COMPRESSION_RATIO = 1_000
MAX_SOURCE_ID_LENGTH = 56
MEDIA_BATCH_BYTES = 64 * 1024 * 1024
MEDIA_BATCH_COUNT = 100

_ASSET_PATTERN = re.compile(r"asset:([A-Za-z0-9._/-]+)")
_SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")
_QBANK_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
_YEAR_PATTERN = re.compile(r"^\d{4}$")


@dataclass(frozen=True, slots=True)
class ContainerMedia:
    path: str
    sha256: str
    byte_size: int | None = None
    mime_type: str | None = None


@dataclass(frozen=True, slots=True)
class ContainerRecord:
    index: int
    filename: str
    fields: dict[str, str]
    guid: str | None = None
    source_id: str | None = None
    tags: tuple[str, ...] = ()
    # Explicit note importance tier (1-3); None inherits.
    importance: int | None = None
    importance_reset: bool = False
    retention: float | None = None
    revision: int | None = None
    content_hash: str | None = None
    asset_paths: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class ContainerRecordError:
    index: int
    filename: str
    code: str
    message: str


@dataclass(frozen=True, slots=True)
class ContainerManifest:
    format_version: int
    qbank_id: str
    year: str
    deck_path: str | None
    note_type_path: str
    record_count: int
    media: tuple[ContainerMedia, ...]
    created_at: str | None
    generator: str | None
    source: str | None
    warnings: tuple[str, ...]
    split_set: SplitSet | None = None


@dataclass(frozen=True, slots=True)
class ParsedContainer:
    manifest: ContainerManifest
    note_type_definition: NoteTypeDefinition
    note_type_name: str
    note_type_fields: tuple[str, ...]
    records: tuple[ContainerRecord, ...]
    record_errors: tuple[ContainerRecordError, ...]
    media: tuple[ContainerMedia, ...]
    warnings: tuple[str, ...]
    record_count: int
    container_size: int
    media_bytes: int
    root_prefix: str = ""

    @property
    def qbank_id(self) -> str:
        return self.manifest.qbank_id

    @property
    def year(self) -> str:
        return self.manifest.year

    @property
    def deck_path(self) -> str | None:
        return self.manifest.deck_path

    @property
    def source(self) -> str | None:
        return self.manifest.source

    @property
    def note_type_hint(self) -> str:
        return self.note_type_name

    @property
    def split_set(self) -> SplitSet | None:
        return self.manifest.split_set


def parse_container(fileobj: BinaryIO) -> ParsedContainer:
    """Read and validate the container structure without writing anything."""
    archive, size = zip_guard.open_zip(
        fileobj,
        size_limit=MAX_CONTAINER_BYTES,
        fail=ContainerFormatError,
        too_large=ContainerTooLarge,
    )
    with archive:
        return _parse_archive(archive, size)


def _parse_archive(archive: zipfile.ZipFile, size: int) -> ParsedContainer:
    infos = zip_guard.collect_entries(
        archive,
        max_entries=MAX_ENTRIES,
        max_uncompressed=MAX_UNCOMPRESSED_BYTES,
        max_ratio=MAX_COMPRESSION_RATIO,
        fail=ContainerFormatError,
    )

    root = zip_guard.root_prefix(infos, fail=ContainerFormatError)
    relative = {
        name[len(root) :]: info for name, info in infos.items()
    }
    warnings: list[str] = []
    for name in sorted(relative):
        if name == "manifest.json" or _is_note_type_name(name):
            continue
        if _is_record_name(name) or _is_media_name(name):
            continue
        warnings.append(f"Ignored unknown container entry {name!r}.")
    relative = {
        name: info
        for name, info in relative.items()
        if name == "manifest.json"
        or _is_note_type_name(name)
        or _is_record_name(name)
        or _is_media_name(name)
    }

    manifest_info = relative.get("manifest.json")
    if manifest_info is None:
        raise ContainerFormatError("The container has no manifest.json.")
    try:
        raw_manifest = zip_guard.read_json(
            archive, manifest_info, MAX_MANIFEST_BYTES
        )
    except ValueError as exc:
        raise ContainerFormatError(str(exc)) from exc
    manifest = _manifest(raw_manifest)
    warnings.extend(manifest.warnings)

    note_type_info = relative.get(manifest.note_type_path)
    if note_type_info is None:
        raise ContainerFormatError(
            f"The container has no {manifest.note_type_path!r}."
        )
    if note_type_info.file_size > MAX_NOTE_TYPE_BYTES:
        raise ContainerFormatError(
            "The embedded note type is larger than the 4 MB limit."
        )
    try:
        note_type_text = archive.read(note_type_info).decode("utf-8-sig")
        note_type_payload = parse_note_type_document(note_type_text)
        parsed_type = decode_note_type_document(note_type_payload)
    except (ValueError, UnicodeDecodeError) as exc:
        raise ContainerFormatError(
            f"The embedded note type is invalid: {exc}"
        ) from exc

    media = manifest.media
    declared_count = manifest.record_count

    media_by_path = {entry.path: entry for entry in media}
    for entry in media:
        entry_info = relative.get(entry.path)
        if entry_info is None:
            raise ContainerFormatError(
                f"Media entry {entry.path!r} is listed but missing."
            )
        if (
            entry.byte_size is not None
            and entry.byte_size != entry_info.file_size
        ):
            raise ContainerFormatError(
                f"Media entry {entry.path!r} has a different size than declared."
            )

    record_names = sorted(
        name for name in relative if _is_record_name(name)
    )
    if not record_names:
        raise ContainerFormatError("The container has no records.")
    if len(record_names) > MAX_RECORDS:
        raise ContainerFormatError(
            f"The container has more than {MAX_RECORDS} records."
        )
    if len(record_names) != declared_count:
        raise ContainerFormatError(
            "The manifest record_count does not match the records in the container."
        )

    records: list[ContainerRecord] = []
    record_errors: list[ContainerRecordError] = []
    for index, name in enumerate(record_names, start=1):
        try:
            payload = zip_guard.read_json(
                archive, relative[name], MAX_RECORD_JSON_BYTES
            )
            records.append(
                _record(
                    index,
                    name,
                    payload,
                    media_by_path,
                    version=manifest.format_version,
                )
            )
        except ValueError as exc:
            record_errors.append(
                ContainerRecordError(
                    index=index,
                    filename=name,
                    code="invalid_record",
                    message=str(exc),
                )
            )

    used = {
        path
        for record in records
        for path in record.asset_paths
    }
    for entry in media:
        if entry.path not in used:
            warnings.append(
                f"Media entry {entry.path!r} is not used by any record."
            )

    media_bytes = sum(
        relative[entry.path].file_size for entry in media
    )
    return ParsedContainer(
        manifest=manifest,
        note_type_definition=parsed_type.definition,
        note_type_name=parsed_type.definition.name,
        note_type_fields=tuple(
            field.name for field in parsed_type.definition.fields
        ),
        records=tuple(records),
        record_errors=tuple(record_errors),
        media=media,
        warnings=tuple(warnings),
        record_count=declared_count,
        container_size=size,
        media_bytes=media_bytes,
        root_prefix=root,
    )


def _is_record_name(name: str) -> bool:
    if not name.startswith("records/") or not name.endswith(".json"):
        return False
    inner = name[len("records/") : -len(".json")]
    return "/" not in inner and zip_guard.safe_relative(inner)


def _is_media_name(name: str) -> bool:
    if not name.startswith("media/"):
        return False
    inner = name[len("media/") :]
    return "/" not in inner and zip_guard.safe_relative(inner)


def _is_note_type_name(name: str) -> bool:
    return name == "note_type.json"


def _manifest(payload: Any) -> ContainerManifest:
    if not isinstance(payload, dict):
        raise ContainerFormatError("manifest.json must be a JSON object.")
    if payload.get("format") != FSZC_FORMAT:
        raise ContainerFormatError(
            f"Unsupported container format {payload.get('format')!r}."
        )
    version = payload.get("format_version")
    if not isinstance(version, int) or isinstance(version, bool):
        raise ContainerFormatError("manifest.json has no numeric format_version.")
    if version < MIN_FSZC_FORMAT_VERSION:
        raise ContainerFormatError(
            f"Container format version {version} is no longer supported; "
            "re-create it with this version."
        )
    if version > FSZC_FORMAT_VERSION:
        raise UnsupportedContainerVersion(str(version))

    qbank_id = payload.get("qbank_id")
    if (
        not isinstance(qbank_id, str)
        or not _QBANK_PATTERN.match(qbank_id.strip())
    ):
        raise ContainerFormatError(
            "manifest.json needs a qbank_id of 1-64 safe characters."
        )
    qbank_id = qbank_id.strip()

    raw_year = payload.get("year")
    if isinstance(raw_year, bool) or not isinstance(raw_year, (str, int)):
        raise ContainerFormatError(
            "manifest.json needs a four-digit year."
        )
    year = str(raw_year).strip()
    if not _YEAR_PATTERN.match(year):
        raise ContainerFormatError(
            "manifest.json needs a four-digit year."
        )

    note_type_path = payload.get("note_type")
    if (
        not isinstance(note_type_path, str)
        or not note_type_path.strip()
        or not _is_note_type_name(note_type_path.strip())
    ):
        raise ContainerFormatError(
            "manifest.json note_type must name 'note_type.json'."
        )
    note_type_path = note_type_path.strip()

    deck_path = payload.get("deck_path")
    if deck_path is not None:
        if not isinstance(deck_path, str):
            raise ContainerFormatError("deck_path must be a string.")
        deck_path = deck_path.strip() or None
        if deck_path is not None and len(deck_path) > 1000:
            raise ContainerFormatError(
                "deck_path must be at most 1000 characters."
            )

    record_count = payload.get("record_count")
    if (
        not isinstance(record_count, int)
        or isinstance(record_count, bool)
        or not 1 <= record_count <= MAX_RECORDS
    ):
        raise ContainerFormatError(
            "manifest.json must declare a record_count between 1 and "
            f"{MAX_RECORDS}."
        )

    raw_media = payload.get("media", [])
    if not isinstance(raw_media, list):
        raise ContainerFormatError("manifest.json media must be a list.")
    media: list[ContainerMedia] = []
    seen: set[str] = set()
    for item in raw_media:
        if not isinstance(item, dict):
            raise ContainerFormatError("Each media entry must be an object.")
        path = item.get("path")
        if not isinstance(path, str) or not _is_media_name(path):
            raise ContainerFormatError(f"Invalid media path {path!r}.")
        if path in seen:
            raise ContainerFormatError(f"Duplicate media path {path!r}.")
        seen.add(path)
        sha256 = item.get("sha256")
        if not isinstance(sha256, str) or not _SHA256_PATTERN.match(sha256):
            raise ContainerFormatError(
                f"Media entry {path!r} needs a lowercase SHA-256."
            )
        byte_size = item.get("byte_size")
        if byte_size is not None and (
            not isinstance(byte_size, int)
            or isinstance(byte_size, bool)
            or byte_size < 0
        ):
            raise ContainerFormatError(
                f"Media entry {path!r} has an invalid byte_size."
            )
        mime_type = item.get("mime_type")
        if mime_type is not None and not isinstance(mime_type, str):
            raise ContainerFormatError(
                f"Media entry {path!r} has an invalid mime_type."
            )
        media.append(
            ContainerMedia(
                path=path,
                sha256=sha256,
                byte_size=byte_size,
                mime_type=mime_type,
            )
        )

    created_at = payload.get("created_at")
    if created_at is not None and not isinstance(created_at, str):
        raise ContainerFormatError("created_at must be a string.")
    generator = payload.get("generator")
    if generator is not None and not isinstance(generator, str):
        raise ContainerFormatError("generator must be a string.")
    source = payload.get("source")
    if source is not None:
        if not isinstance(source, str):
            raise ContainerFormatError("source must be a string.")
        source = source.strip()
        if not source:
            source = None
        elif len(source) > 200:
            raise ContainerFormatError(
                "source must be at most 200 characters."
            )

    warnings: list[str] = []
    known = {
        "format",
        "format_version",
        "qbank_id",
        "year",
        "deck_path",
        "note_type",
        "record_count",
        "media",
        "created_at",
        "generator",
        "source",
        "set",
    }
    for key in sorted(set(payload) - known):
        warnings.append(f"Ignored unknown manifest key {key!r}.")
    return ContainerManifest(
        format_version=version,
        qbank_id=qbank_id,
        year=year,
        deck_path=deck_path,
        note_type_path=note_type_path,
        record_count=record_count,
        media=tuple(media),
        created_at=created_at,
        generator=generator,
        source=source,
        warnings=tuple(warnings),
        split_set=parse_set_block(payload.get("set")),
    )


def _record(
    index: int,
    filename: str,
    payload: Any,
    media_by_path: Mapping[str, ContainerMedia],
    *,
    version: int,
) -> ContainerRecord:
    if not isinstance(payload, dict):
        raise ValueError("The record must be a JSON object.")
    raw_fields = payload.get("fields")
    if not isinstance(raw_fields, dict) or not raw_fields:
        raise ValueError("The record needs a non-empty fields object.")
    fields: dict[str, str] = {}
    for name, value in raw_fields.items():
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Every field name must be a non-empty string.")
        if not isinstance(value, str):
            raise ValueError(f"Field {name!r} must be text.")
        fields[name] = value

    guid = payload.get("guid")
    if not isinstance(guid, str) or not guid.strip():
        raise ValueError("every record needs a GUID")
    guid = guid.strip()
    try:
        parsed_guid = UUID(guid)
    except ValueError as exc:
        raise ValueError("guid must be a UUID") from exc
    guid = str(parsed_guid)

    if "source_id" in payload:
        raise ValueError(
            "source_id is not supported; the GUID and question_id identify "
            "the record"
        )

    question_id = fields.get("question_id")
    if not isinstance(question_id, str) or not question_id.strip():
        raise ValueError("the question_id field is required")

    tags_value = payload.get("tags", [])
    if not isinstance(tags_value, list) or any(
        not isinstance(tag, str) for tag in tags_value
    ):
        raise ValueError("tags must be a list of strings.")
    try:
        tags = normalize_note_tags(tags_value)
    except InvalidNote as exc:
        raise ValueError(str(exc)) from exc

    if version >= 3:
        raw_importance = payload.get("importance")
        importance = (
            None
            if raw_importance is None or raw_importance == ""
            else validate_tier(raw_importance)
        )
        importance_reset = False
    else:
        priority = payload.get("priority")
        if priority is not None and (
            not isinstance(priority, int)
            or isinstance(priority, bool)
            or not 1 <= priority <= 5
        ):
            raise ValueError("priority must be between 1 and 5.")
        # The v2 exporter omitted priority for inherited cards, so absence
        # cannot mean inherit. Every v2 record resets to explicit c and is
        # counted as a discarded priority.
        importance = 3
        importance_reset = True
    retention = payload.get("retention")
    if retention is not None and (
        not isinstance(retention, (int, float))
        or isinstance(retention, bool)
        or not 0.80 <= float(retention) <= 0.97
    ):
        raise ValueError("retention must be between 0.80 and 0.97.")
    revision = payload.get("revision")
    if revision is not None and (
        not isinstance(revision, int)
        or isinstance(revision, bool)
        or revision < 1
    ):
        raise ValueError("revision must be a positive integer.")
    content_hash = payload.get("content_hash")
    if content_hash is not None and not isinstance(content_hash, str):
        raise ValueError("content_hash must be a string.")

    asset_paths = tuple(
        sorted(set(_ASSET_PATTERN.findall("\n".join(fields.values()))))
    )
    for path in asset_paths:
        if path not in media_by_path:
            raise ValueError(f"Unknown media asset {path!r}.")

    return ContainerRecord(
        index=index,
        filename=filename,
        fields=fields,
        guid=guid,
        tags=tags,
        importance=importance,
        importance_reset=importance_reset,
        retention=float(retention) if retention is not None else None,
        revision=revision,
        content_hash=content_hash,
        asset_paths=asset_paths,
    )


def import_container(
    fileobj: BinaryIO,
    *,
    content_service: ContentService,
    media_service: MediaService,
    user_id: UserId,
    options: NoteImportOptions,
    progress: ProgressReporter | None = None,
) -> tuple[ImportReport, dict[str, int], str]:
    """Validate the container, ingest its media, then run the note engine.

    Returns the report, counts, and the resolved note-type key.
    """
    container = parse_container(fileobj)
    if progress is not None:
        progress.phase("reading", total=container.record_count)
    note_type = _resolve_container_note_type(
        content_service, user_id, container, options.note_type_key
    )
    options = replace(
        options,
        note_type_key=note_type.key,
        deck_path=options.deck_path or container.deck_path,
    )
    if options.source_default is None and container.source is not None:
        options = replace(options, source_default=container.source)

    pre_errors: list[ImportIssue] = []
    skipped = 0
    for error in container.record_errors:
        skipped += 1
        pre_errors.append(
            ImportIssue(
                code=error.code,
                message=f"{error.filename}: {error.message}",
                row=error.index,
            )
        )

    valid: list[tuple[ContainerRecord, dict[str, str]]] = []
    first_field = note_type.fields[0].name
    for record in container.records:
        try:
            validate_note_fields(note_type, record.fields)
            if not record.fields.get(first_field, "").strip():
                raise InvalidNote("the first field is required")
        except InvalidNote as exc:
            skipped += 1
            pre_errors.append(
                ImportIssue(
                    code="invalid_note",
                    message=f"{record.filename}: {exc}",
                    row=record.index,
                )
            )
            continue
        valid.append((record, dict(record.fields)))

    needed = sorted(
        {path for record, _ in valid for path in record.asset_paths}
    )
    path_to_media, invalid_assets, media_counts = _ingest_media(
        fileobj,
        container,
        needed,
        media_service=media_service,
        user_id=user_id,
        progress=progress,
    )

    cancelled = progress is not None and progress.cancelled
    if cancelled:
        # Media was interrupted: no record can be written, but the already
        # ingested assets stay in the library.
        if progress is not None:
            progress.phase(
                "notes", total=container.record_count, processed=skipped
            )
        engine_report = ImportReport(cancelled=True)
    importance_reset = 0
    if not cancelled:
        items: list[IncomingNote] = []
        for record, fields in valid:
            missing = [
                path for path in record.asset_paths if path not in path_to_media
            ]
            if missing:
                skipped += 1
                pre_errors.append(
                    ImportIssue(
                        code="invalid_asset",
                        message=(
                            f"{record.filename}: unusable media "
                            f"{', '.join(missing[:3])}"
                        ),
                        row=record.index,
                    )
                )
                continue
            rewritten = {
                name: _ASSET_PATTERN.sub(
                    lambda match: path_to_media[match.group(1)], value
                )
                for name, value in fields.items()
            }
            tags = tuple(
                dict.fromkeys(
                    (
                        *record.tags,
                        f"qbank::{container.qbank_id}",
                        f"year::{container.year}",
                    )
                )
            )
            items.append(
                IncomingNote(
                    fields=rewritten,
                    guid=record.guid,
                    tags=tags,
                    importance=record.importance,
                    # A missing v3 importance means "inherit", not "use the
                    # import default"; v2 records already carry explicit c.
                    default_importance=None,
                    retention=record.retention,
                    revision=record.revision,
                    content_hash=record.content_hash,
                    row=record.index,
                )
            )
            if record.importance_reset:
                importance_reset += 1

        if progress is not None:
            progress.phase(
                "notes", total=container.record_count, processed=skipped
            )
        engine_report = import_notes(
            content_service,
            user_id,
            options,
            items,
            on_progress=(
                None
                if progress is None
                else lambda handled, label: progress.advance(
                    skipped + handled, label
                )
            ),
            should_cancel=(
                None if progress is None else lambda: progress.cancelled
            ),
        )
    warnings = (
        tuple(
            ImportIssue(code="container_warning", message=warning)
            for warning in container.warnings
        )
        + engine_report.warnings
    )
    if engine_report.source_missing > 0:
        warnings = warnings + (
            ImportIssue(
                code="source_missing",
                message=(
                    f"{engine_report.source_missing} record"
                    f"{'' if engine_report.source_missing == 1 else 's'} "
                    "have no source; set one before import or use a batch "
                    "tag to find them later."
                ),
            ),
        )
    report = ImportReport(
        added=engine_report.added,
        updated=engine_report.updated,
        unchanged=engine_report.unchanged,
        ignored=engine_report.ignored,
        skipped=engine_report.skipped + skipped,
        total_rows=container.record_count,
        cards_added=engine_report.cards_added,
        errors=tuple(pre_errors + list(engine_report.errors))[:MAX_ERRORS],
        warnings=warnings,
        errors_total=len(pre_errors) + engine_report.errors_total,
        source_filled=engine_report.source_filled,
        source_replaced=engine_report.source_replaced,
        source_kept=engine_report.source_kept,
        source_missing=engine_report.source_missing,
        importance_reset=importance_reset,
        cancelled=engine_report.cancelled,
    )
    counts = {
        "records": container.record_count,
        "importance_reset": importance_reset,
        "media_imported": media_counts["created"],
        "media_reused": media_counts["reused"],
        "media_restored": media_counts["restored"],
        "media_ignored": len(container.media) - len(needed),
        "media_invalid": len(invalid_assets),
        "source_filled": engine_report.source_filled,
        "source_replaced": engine_report.source_replaced,
        "source_kept": engine_report.source_kept,
        "source_missing": engine_report.source_missing,
    }
    return report, counts, note_type.key


def _type_signature(definition: NoteTypeDefinition) -> tuple[Any, ...]:
    """Identify a definition for reuse, ignoring its local display name.

    A note type imported from a file may be stored as ``Name (imported)``
    while a later container still carries the original name. Matching on the
    name would create another copy of an otherwise identical type and make
    every later update land on a different type. The name is chosen
    separately from the matching candidates.
    """
    return (
        definition.schema_version,
        tuple(
            (
                field.name,
                field.field_type,
                field.required,
                field.ordinal,
            )
            for field in sorted(
                definition.fields, key=lambda field: field.ordinal
            )
        ),
        tuple(
            (
                template.key,
                template.name,
                template.ordinal,
                tuple(sorted(template.render.items())),
            )
            for template in sorted(
                definition.templates, key=lambda template: template.ordinal
            )
        ),
        definition.latex_header,
        definition.latex_footer,
        definition.latex_svg,
        definition.sort_field_ordinal,
        definition.allows_multiple_correct,
        definition.quick_add,
    )


def _resolve_container_note_type(
    content_service: ContentService,
    user_id: UserId,
    container: ParsedContainer,
    chosen: str | None,
) -> Any:
    """Use the chosen type, or match-or-copy the embedded definition."""
    if chosen:
        note_type = content_service.get_note_type_by_key(user_id, chosen)
        if note_type.kind != "multiple_choice":
            raise ContainerFormatError(
                "The specialized UWorld import needs a Multiple Choice note "
                "type."
            )
        return note_type
    signature = _type_signature(container.note_type_definition)
    source_name = container.note_type_definition.name
    candidates = [
        note_type
        for note_type in content_service.list_note_types(
            user_id, include_hidden=True
        )
        if _type_signature(note_type_definition(note_type)) == signature
    ]
    if candidates:
        exact = next(
            (
                note_type
                for note_type in candidates
                if note_type.name.casefold() == source_name.casefold()
            ),
            None,
        )
        return exact if exact is not None else candidates[0]
    try:
        created = content_service.create_note_type_from_definition(
            user_id, container.note_type_definition
        )
    except InvalidNoteType as exc:
        raise ContainerFormatError(
            f"The embedded note type is invalid: {exc}"
        ) from exc
    if created.kind != "multiple_choice":
        raise ContainerFormatError(
            "The specialized UWorld import needs a Multiple Choice note type."
        )
    return created


def _ingest_media(
    fileobj: BinaryIO,
    container: ParsedContainer,
    needed: Sequence[str],
    *,
    media_service: MediaService,
    user_id: UserId,
    progress: ProgressReporter | None = None,
) -> tuple[dict[str, str], dict[str, str], dict[str, int]]:
    path_to_media: dict[str, str] = {}
    invalid: dict[str, str] = {}
    counts = {"created": 0, "reused": 0, "restored": 0}
    seen: dict[str, set[str]] = {
        "created": set(),
        "reused": set(),
        "restored": set(),
    }
    if not needed:
        return path_to_media, invalid, counts

    done = 0

    def report(path: str) -> None:
        nonlocal done
        done += 1
        if progress is not None:
            progress.advance(done, PurePosixPath(path).name)

    if progress is not None:
        progress.phase("media", total=len(needed), processed=0)

    media_by_path = {entry.path: entry for entry in container.media}
    fileobj.seek(0)
    with zipfile.ZipFile(fileobj) as archive:
        batch: list[tuple[str, bytes]] = []
        batch_bytes = 0
        for path in needed:
            if progress is not None and progress.cancelled:
                break
            entry = media_by_path[path]
            info = archive.getinfo(f"{container.root_prefix}{path}")
            if info.file_size > MAX_UPLOAD_BYTES:
                invalid[path] = "larger than the 250 MB media limit"
                report(path)
                continue
            data = archive.read(info)
            if hashlib.sha256(data).hexdigest() != entry.sha256:
                invalid[path] = "SHA-256 does not match the manifest"
                report(path)
                continue
            try:
                probed = probe_media(data)
            except (InvalidMedia, UnsupportedMediaType):
                invalid[path] = "not a supported image, video, or audio file"
                report(path)
                continue
            limit = size_limit_for(probed.mime_type)
            if len(data) > limit:
                kind = probed.mime_type.split("/", 1)[0]
                invalid[path] = (
                    f"larger than the {limit // (1024 * 1024)} MB {kind} limit"
                )
                report(path)
                continue
            if batch and (
                len(batch) >= MEDIA_BATCH_COUNT
                or batch_bytes + len(data) > MEDIA_BATCH_BYTES
            ):
                _flush_media_batch(
                    batch,
                    path_to_media,
                    counts,
                    seen,
                    media_service=media_service,
                    user_id=user_id,
                )
                batch = []
                batch_bytes = 0
            batch.append((path, data))
            batch_bytes += len(data)
            if len(batch) >= MEDIA_BATCH_COUNT:
                _flush_media_batch(
                    batch,
                    path_to_media,
                    counts,
                    seen,
                    media_service=media_service,
                    user_id=user_id,
                )
                batch = []
                batch_bytes = 0
            report(path)
        if batch:
            _flush_media_batch(
                batch,
                path_to_media,
                counts,
                seen,
                media_service=media_service,
                user_id=user_id,
            )
    return path_to_media, invalid, counts


def _flush_media_batch(
    batch: Sequence[tuple[str, bytes]],
    path_to_media: dict[str, str],
    counts: dict[str, int],
    seen: dict[str, set[str]],
    *,
    media_service: MediaService,
    user_id: UserId,
) -> None:
    items = [
        MediaIngestItem(
            data=data,
            original_name=PurePosixPath(path).name,
        )
        for path, data in batch
    ]
    results = media_service.import_many(user_id, items)
    for path, data in batch:
        sha256 = hashlib.sha256(data).hexdigest()
        result = results.get(sha256)
        if result is None:
            continue
        path_to_media[path] = f"media:{result.media_id}"
        if result.created:
            bucket = "created"
        elif result.restored:
            bucket = "restored"
        else:
            bucket = "reused"
        if sha256 not in seen[bucket]:
            seen[bucket].add(sha256)
            counts[bucket] += 1
