"""FSZC container import: a ZIP with JSON records and their media.

The container is transport only. It is never stored as a media blob or a
backup; media entries go through the normal content-addressed media store so
identical bytes are deduplicated per user.
"""

from __future__ import annotations

import hashlib
import json
import re
import zipfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from pathlib import PurePosixPath
from typing import Any, BinaryIO

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.errors import InvalidNote
from fsrs_cards_api.modules.content.note_tags import normalize_note_tags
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

from .errors import (
    ContainerFormatError,
    ContainerTooLarge,
    UnsupportedContainerVersion,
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

FSZC_FORMAT = "fsrs-cards-container"
FSZC_FORMAT_VERSION = 1

MAX_CONTAINER_BYTES = 4_000_000_000
MAX_UNCOMPRESSED_BYTES = 6 * 1024 * 1024 * 1024
MAX_ENTRIES = 20_000
MAX_RECORDS = 10_000
MAX_MANIFEST_BYTES = 1024 * 1024
MAX_RECORD_JSON_BYTES = 1024 * 1024
MAX_COMPRESSION_RATIO = 1_000
MAX_SOURCE_ID_LENGTH = 56
MEDIA_BATCH_BYTES = 64 * 1024 * 1024
MEDIA_BATCH_COUNT = 100

_ASSET_PATTERN = re.compile(r"asset:([A-Za-z0-9._/-]+)")
_SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")
_PATH_PATTERN = re.compile(r"^[A-Za-z0-9._/-]+$")
_SOURCE_PATTERN = re.compile(r"^[A-Za-z0-9._:-]+$")
_ALLOWED_COMPRESSION = frozenset({zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED})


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
    priority: int | None = None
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
class ParsedContainer:
    note_type_hint: str
    records: tuple[ContainerRecord, ...]
    record_errors: tuple[ContainerRecordError, ...]
    media: tuple[ContainerMedia, ...]
    warnings: tuple[str, ...]
    record_count: int
    container_size: int
    media_bytes: int
    root_prefix: str = ""
    created_at: str | None = None
    generator: str | None = None
    source: str | None = None


def parse_container(fileobj: BinaryIO) -> ParsedContainer:
    """Read and validate the container structure without writing anything."""
    fileobj.seek(0, 2)
    size = fileobj.tell()
    fileobj.seek(0)
    if size == 0:
        raise ContainerFormatError("The container is empty.")
    if size > MAX_CONTAINER_BYTES:
        raise ContainerTooLarge(MAX_CONTAINER_BYTES)

    try:
        archive = zipfile.ZipFile(fileobj)
    except zipfile.BadZipFile as exc:
        raise ContainerFormatError(
            "The file is not a valid FSZC ZIP container."
        ) from exc

    with archive:
        return _parse_archive(archive, size)


def _parse_archive(archive: zipfile.ZipFile, size: int) -> ParsedContainer:
    infos: dict[str, zipfile.ZipInfo] = {}
    uncompressed = 0
    entries = 0
    for info in archive.infolist():
        if info.is_dir():
            continue
        entries += 1
        if entries > MAX_ENTRIES:
            raise ContainerFormatError(
                f"The container has more than {MAX_ENTRIES} entries."
            )
        name = info.filename
        if "\\" in name or "\x00" in name:
            raise ContainerFormatError(f"Invalid entry name: {name!r}.")
        if _ignored_name(name):
            continue
        if _unsafe_entry(name):
            raise ContainerFormatError(f"Unsafe entry name: {name!r}.")
        if info.flag_bits & (0x1 | 0x40):
            raise ContainerFormatError(f"Encrypted entry is not supported: {name!r}.")
        if info.compress_type not in _ALLOWED_COMPRESSION:
            raise ContainerFormatError(
                f"Unsupported compression for {name!r}; use store or deflate."
            )
        if info.file_size < 0 or info.compress_size < 0:
            raise ContainerFormatError(f"Invalid entry size for {name!r}.")
        uncompressed += info.file_size
        if uncompressed > MAX_UNCOMPRESSED_BYTES:
            raise ContainerTooLarge(MAX_UNCOMPRESSED_BYTES)
        if (
            info.compress_size > 0
            and info.file_size > 1024 * 1024
            and info.file_size / info.compress_size > MAX_COMPRESSION_RATIO
        ):
            raise ContainerFormatError(
                f"Suspicious compression ratio for {name!r}."
            )
        if name in infos:
            raise ContainerFormatError(f"Duplicate entry name: {name!r}.")
        infos[name] = info

    if not infos:
        raise ContainerFormatError("The container has no files.")

    root = _root_prefix(infos)
    relative = {
        name[len(root) :]: info for name, info in infos.items()
    }
    warnings: list[str] = []
    for name in sorted(relative):
        if name == "manifest.json":
            continue
        if _is_record_name(name) or _is_media_name(name):
            continue
        warnings.append(f"Ignored unknown container entry {name!r}.")
    relative = {
        name: info
        for name, info in relative.items()
        if name == "manifest.json"
        or _is_record_name(name)
        or _is_media_name(name)
    }

    manifest_info = relative.get("manifest.json")
    if manifest_info is None:
        raise ContainerFormatError("The container has no manifest.json.")
    try:
        manifest = _read_json(archive, manifest_info, MAX_MANIFEST_BYTES)
    except ValueError as exc:
        raise ContainerFormatError(str(exc)) from exc
    (
        note_type_hint,
        declared_count,
        media,
        created_at,
        generator,
        source,
        manifest_warnings,
    ) = _manifest(manifest)
    warnings.extend(manifest_warnings)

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
            payload = _read_json(
                archive, relative[name], MAX_RECORD_JSON_BYTES
            )
            records.append(_record(index, name, payload, media_by_path))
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
        note_type_hint=note_type_hint,
        records=tuple(records),
        record_errors=tuple(record_errors),
        media=media,
        warnings=tuple(warnings),
        record_count=declared_count,
        container_size=size,
        media_bytes=media_bytes,
        root_prefix=root,
        created_at=created_at,
        generator=generator,
        source=source,
    )


def _root_prefix(infos: Mapping[str, zipfile.ZipInfo]) -> str:
    if "manifest.json" in infos:
        return ""
    candidates = [
        name
        for name in infos
        if name.endswith("/manifest.json") and name.count("/") == 1
    ]
    if len(candidates) != 1:
        raise ContainerFormatError(
            "The container must contain manifest.json at its root or inside one "
            "top-level folder."
        )
    prefix = candidates[0][: -len("manifest.json")]
    if any(not name.startswith(prefix) for name in infos):
        raise ContainerFormatError(
            "The container mixes entries from different top-level folders."
        )
    return prefix


def _ignored_name(name: str) -> bool:
    return "__MACOSX/" in name or name.endswith(".DS_Store")


def _unsafe_entry(name: str) -> bool:
    if name.startswith("/") or ":" in name:
        return True
    return any(part in ("", ".", "..") for part in name.split("/"))


def _is_record_name(name: str) -> bool:
    if not name.startswith("records/") or not name.endswith(".json"):
        return False
    inner = name[len("records/") : -len(".json")]
    return "/" not in inner and _safe_relative(inner)


def _is_media_name(name: str) -> bool:
    if not name.startswith("media/"):
        return False
    inner = name[len("media/") :]
    return "/" not in inner and _safe_relative(inner)


def _safe_relative(value: str) -> bool:
    if not value or not _PATH_PATTERN.match(value):
        return False
    if any(part in ("", ".", "..") for part in value.split("/")):
        return False
    return True


def _read_json(archive: zipfile.ZipFile, info: zipfile.ZipInfo, limit: int) -> Any:
    if info.file_size > limit:
        raise ValueError(
            f"{info.filename!r} is larger than the {limit}-byte limit."
        )
    try:
        data = archive.read(info)
    except (zipfile.BadZipFile, RuntimeError) as exc:
        raise ValueError(f"{info.filename!r} could not be read: {exc}") from exc
    try:
        return json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError(f"{info.filename!r} is not valid UTF-8 JSON.") from exc


def _manifest(
    payload: Any,
) -> tuple[
    str,
    int,
    tuple[ContainerMedia, ...],
    str | None,
    str | None,
    str | None,
    list[str],
]:
    if not isinstance(payload, dict):
        raise ContainerFormatError("manifest.json must be a JSON object.")
    if payload.get("format") != FSZC_FORMAT:
        raise ContainerFormatError(
            f"Unsupported container format {payload.get('format')!r}."
        )
    version = payload.get("format_version")
    if not isinstance(version, int) or isinstance(version, bool):
        raise ContainerFormatError("manifest.json has no numeric format_version.")
    if version > FSZC_FORMAT_VERSION:
        raise UnsupportedContainerVersion(str(version))
    if version != FSZC_FORMAT_VERSION:
        raise ContainerFormatError(f"Unsupported container version {version}.")

    hint = payload.get("note_type")
    if not isinstance(hint, str) or not hint.strip() or len(hint) > 120:
        raise ContainerFormatError(
            "manifest.json must name the target note type."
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
        "note_type",
        "record_count",
        "media",
        "created_at",
        "generator",
        "source",
    }
    for key in sorted(set(payload) - known):
        warnings.append(f"Ignored unknown manifest key {key!r}.")
    return (
        hint.strip(),
        record_count,
        tuple(media),
        created_at,
        generator,
        source,
        warnings,
    )


def _record(
    index: int,
    filename: str,
    payload: Any,
    media_by_path: Mapping[str, ContainerMedia],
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
    if guid is not None:
        if not isinstance(guid, str) or not guid.strip():
            raise ValueError("guid must be a non-empty string.")
        guid = guid.strip()
        if len(guid) > 64:
            raise ValueError("guid must be at most 64 characters.")
    source_id = payload.get("source_id")
    if source_id is not None:
        if not isinstance(source_id, str):
            raise ValueError("source_id must be a string.")
        source_id = source_id.strip()
        if (
            not source_id
            or len(source_id) > MAX_SOURCE_ID_LENGTH
            or not _SOURCE_PATTERN.match(source_id)
        ):
            raise ValueError(
                f"source_id must be 1-{MAX_SOURCE_ID_LENGTH} safe characters."
            )

    tags_value = payload.get("tags", [])
    if isinstance(tags_value, str):
        tags_value = [tag for tag in tags_value.split(";") if tag.strip()]
    if not isinstance(tags_value, list) or any(
        not isinstance(tag, str) for tag in tags_value
    ):
        raise ValueError("tags must be a list of strings or a ';'-separated string.")
    try:
        tags = normalize_note_tags(tags_value)
    except InvalidNote as exc:
        raise ValueError(str(exc)) from exc

    priority = payload.get("priority")
    if priority is not None and (
        not isinstance(priority, int)
        or isinstance(priority, bool)
        or not 1 <= priority <= 5
    ):
        raise ValueError("priority must be between 1 and 5.")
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
        source_id=source_id,
        tags=tags,
        priority=priority,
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
) -> tuple[ImportReport, dict[str, int]]:
    """Validate the container, ingest its media, then run the note engine."""
    container = parse_container(fileobj)
    if progress is not None:
        progress.phase("reading", total=container.record_count)
    if options.source_default is None and container.source is not None:
        options = replace(options, source_default=container.source)
    note_type = content_service.get_note_type_by_key(
        user_id, options.note_type_key
    )
    if note_type.kind != "multiple_choice":
        raise ContainerFormatError(
            "The specialized UWorld import needs a Multiple Choice note type."
        )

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
        # Keep only the fields the record supplied. On Update, an omitted
        # optional field must preserve the existing note's value; an explicit
        # empty string still clears it.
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
    else:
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
            items.append(
                IncomingNote(
                    fields=rewritten,
                    guid=_record_guid(record),
                    tags=record.tags,
                    priority=record.priority,
                    retention=record.retention,
                    revision=record.revision,
                    content_hash=record.content_hash,
                    row=record.index,
                )
            )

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
        cancelled=engine_report.cancelled,
    )
    counts = {
        "records": container.record_count,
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
    return report, counts


def _record_guid(record: ContainerRecord) -> str | None:
    if record.guid is not None:
        return record.guid
    if record.source_id is None:
        return None
    return f"uworld:{record.source_id}"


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
