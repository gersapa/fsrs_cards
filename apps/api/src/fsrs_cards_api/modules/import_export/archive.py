"""The `.fsz` full-collection archive format.

The archive is a ZIP with a small manifest, one JSON array per user-owned
table (large tables are chunked), and a content-addressed media folder. This
module owns the format constants, the section registry, the value codec, and
manifest parsing. Export and import live in ``archive_export`` and
``archive_import``.
"""

from __future__ import annotations

import base64
import hashlib
import json
import zipfile
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import Table

from .set_manifest import SplitSet, parse_set_block

ARCHIVE_FORMAT = "fsrs-cards-archive"
ARCHIVE_FORMAT_VERSION = 3
# v1/v2 manifests stay readable; their card priorities reset to tier c.
LEGACY_ARCHIVE_FORMAT_VERSIONS = (1, 2)
ARCHIVE_EXTENSION = ".fsz"
ARCHIVE_KINDS = ("collection", "deck", "notes")

# The archive is a collection transfer, not a database snapshot, so its caps
# are larger than .fszc's but still bounded against zip bombs.
MAX_ARCHIVE_BYTES = 16 * 1024 * 1024 * 1024
MAX_ARCHIVE_UNCOMPRESSED_BYTES = 32 * 1024 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 200_000
MAX_MANIFEST_BYTES = 8 * 1024 * 1024
MAX_SECTION_BYTES = 256 * 1024 * 1024
MAX_COMPRESSION_RATIO = 1_000
SECTION_CHUNK_RECORDS = 5_000
MIN_ARCHIVE_SCHEMA_VERSION = 44

# Sections omitted from the archive regardless of mode.
PRIVATE_OR_DERIVED = frozenset(
    {
        "users",
        "api_tokens",
        "automation_tokens",
        "automation_token_events",
        "library_meta",
        "media_meta",
        "media_files",
        "media_tags",
        "note_search_fields",
        "browser_cards",
        "retrieval_documents",
        "backup_settings",
    }
)

# Full mode emits these sections. Fresh mode emits the subset marked True.
# A table with a zero row count is omitted from the archive but still declared
# in the manifest with records 0.
SECTION_NAMES: tuple[str, ...] = (
    "note_types",
    "note_type_prefs",
    "presets",
    "preset_options",
    "preset_optimizations",
    "user_settings",
    "decks",
    "tags",
    "notes",
    "note_options",
    "cards",
    "card_definitions",
    "card_importance",
    "importance_labels",
    "review_logs",
    "card_flags",
    "card_suspensions",
    "card_burials",
    "card_skips",
    "card_schedule_changes",
    "groups",
    "weight_profiles",
    "review_sessions",
    "review_session_items",
    "card_presentations",
    "card_presentation_options",
    "assistant_proposal_batches",
    "assistant_proposal_items",
    "assistant_proposal_events",
    "retention_options",
    "review_rating_keys",
    "browser_settings",
    "suggestion_settings",
    "revision_simulator_defaults",
)

FRESH_SECTION_NAMES: tuple[str, ...] = (
    "note_types",
    "note_type_prefs",
    "presets",
    "user_settings",
    "decks",
    "tags",
    "notes",
    "note_options",
    "cards",
    "card_definitions",
)

# A full archive must at least declare the structural sections even when they
# are empty; the rest are optional and default to no rows.
REQUIRED_FULL_SECTIONS: tuple[str, ...] = (
    "note_types",
    "presets",
    "user_settings",
    "decks",
    "notes",
    "cards",
    "card_definitions",
    "review_logs",
)

# Sections that only v1/v2 archives contain. They are parsed so those archives
# stay readable, but their priority rows are discarded and reset to tier c.
LEGACY_SECTION_NAMES: frozenset[str] = frozenset(
    {"card_priorities", "priority_labels", "exam_plans"}
)

# Columns that are rebuilt from source data and must never be exported.
DERIVED_COLUMNS: Mapping[str, frozenset[str]] = {
    "notes": frozenset(
        {
            "search_text_raw",
            "search_text_fold",
            "has_searchable_fields",
            "sort_text",
            "answer_text",
            "tags_text",
        }
    ),
    "decks": frozenset({"path_text", "path_fold"}),
    "tags": frozenset({"name_fold"}),
    "note_types": frozenset(),
    "card_templates": frozenset({"name_fold"}),
}


@dataclass(frozen=True, slots=True)
class SectionMeta:
    name: str
    part: int
    parts: int
    path: str
    records: int
    bytes: int
    sha256: str


@dataclass(frozen=True, slots=True)
class MediaEntry:
    media_id: UUID
    path: str | None
    sha256: str
    byte_size: int
    mime_type: str
    original_name: str
    description: str | None
    created_at: datetime | None
    width: int | None
    height: int | None
    duration_ms: int | None
    tags: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class ParsedManifest:
    format_version: int
    schema_version: int
    exported_at: str
    mode: Literal["full", "fresh"]
    kind: str
    scope: Mapping[str, Any] | None
    media_included: bool
    sections: tuple[SectionMeta, ...]
    media: tuple[MediaEntry, ...]
    counts: Mapping[str, int]
    warnings: tuple[str, ...]
    split_set: SplitSet | None = None


@dataclass(frozen=True, slots=True)
class ParsedArchive:
    manifest: ParsedManifest
    container_size: int
    root_prefix: str


# -- value codec ------------------------------------------------------------


def encode_value(value: Any) -> Any:
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (bytes, bytearray, memoryview)):
        return {
            "$b64": base64.b64encode(bytes(value)).decode("ascii"),
        }
    if isinstance(value, Mapping):
        return {str(key): encode_value(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [encode_value(item) for item in value]
    return value


def decode_value(value: Any) -> Any:
    if isinstance(value, Mapping):
        if set(value) == {"$b64"}:
            return base64.b64decode(str(value["$b64"]))
        return {str(key): decode_value(item) for key, item in value.items()}
    if isinstance(value, list):
        return [decode_value(item) for item in value]
    return value


def encode_row(row: Mapping[str, Any]) -> dict[str, Any]:
    return {str(key): encode_value(value) for key, value in row.items()}


def decode_row(table: Table, row: Mapping[str, Any]) -> dict[str, Any]:
    """Decode a stored row back into values the table's types accept."""
    decoded: dict[str, Any] = {}
    for key, raw in row.items():
        column = table.c.get(key)
        value = decode_value(raw)
        if column is not None and isinstance(value, str):
            python_type = _python_type(column)
            if python_type is UUID:
                value = UUID(value)
            elif python_type is datetime:
                value = datetime.fromisoformat(value)
            elif python_type is date:
                value = date.fromisoformat(value)
        decoded[key] = value
    return decoded


def _python_type(column: Any) -> type[Any] | None:
    current = column.type
    for _ in range(4):
        try:
            value = current.python_type
        except (AttributeError, NotImplementedError):
            value = None
        if isinstance(value, type) and value is not object:
            return value
        current = getattr(current, "impl", None)
        if current is None:
            break
    return None


# -- sections ---------------------------------------------------------------


def section_path(name: str, part: int, parts: int) -> str:
    if parts <= 1:
        return f"sections/{name}.json"
    return f"sections/{name}-{part:04d}.json"


def write_sections(
    archive: zipfile.ZipFile,
    name: str,
    rows: Iterable[Mapping[str, Any]],
    *,
    chunk: int = SECTION_CHUNK_RECORDS,
) -> tuple[SectionMeta, ...]:
    """Write a section (chunked) and return its manifest entries."""
    buffer: list[dict[str, Any]] = []
    written: list[bytes] = []
    total = 0
    for row in rows:
        buffer.append(encode_row(row))
        total += 1
        if len(buffer) >= chunk:
            written.append(_dump_array(buffer))
            buffer = []
    if buffer or not written:
        written.append(_dump_array(buffer))
    parts = len(written)
    metas: list[SectionMeta] = []
    for index, data in enumerate(written, start=1):
        if len(data) > MAX_SECTION_BYTES:
            raise ValueError(
                f"Section {name!r} part {index} exceeds the "
                f"{MAX_SECTION_BYTES}-byte limit."
            )
        path = section_path(name, index, parts)
        archive.writestr(path, data, compress_type=zipfile.ZIP_DEFLATED)
        metas.append(
            SectionMeta(
                name=name,
                part=index,
                parts=parts,
                path=path,
                records=_array_length(data),
                bytes=len(data),
                sha256=hashlib.sha256(data).hexdigest(),
            )
        )
    return tuple(metas)


def _dump_array(rows: Sequence[Mapping[str, Any]]) -> bytes:
    return json.dumps(
        list(rows),
        ensure_ascii=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")


def _array_length(data: bytes) -> int:
    try:
        value = json.loads(data)
    except json.JSONDecodeError:
        return 0
    return len(value) if isinstance(value, list) else 0


def read_section(
    archive: zipfile.ZipFile,
    meta: SectionMeta,
    *,
    prefix: str = "",
) -> list[dict[str, Any]]:
    entry = f"{prefix}{meta.path}"
    try:
        info = archive.getinfo(entry)
    except KeyError as exc:
        raise ValueError(
            f"Section {meta.name!r} part {meta.part} is missing."
        ) from exc
    if info.file_size > MAX_SECTION_BYTES:
        raise ValueError(f"Section {meta.path!r} is too large.")
    data = archive.read(info)
    if len(data) != meta.bytes:
        raise ValueError(f"Section {meta.path!r} has a different byte size.")
    if hashlib.sha256(data).hexdigest() != meta.sha256:
        raise ValueError(f"Section {meta.path!r} failed its SHA-256 check.")
    try:
        value = json.loads(data)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Section {meta.path!r} is not valid JSON.") from exc
    if not isinstance(value, list):
        raise ValueError(f"Section {meta.path!r} must be a JSON array.")
    return [item for item in value if isinstance(item, dict)]


def iter_section_rows(
    archive: zipfile.ZipFile,
    sections: Sequence[SectionMeta],
    name: str,
) -> Iterable[dict[str, Any]]:
    for meta in sorted(
        (item for item in sections if item.name == name),
        key=lambda item: item.part,
    ):
        yield from read_section(archive, meta)


# -- manifest ---------------------------------------------------------------


def build_manifest(
    *,
    schema_version: int,
    exported_at: str,
    mode: str,
    sections: Sequence[SectionMeta],
    media: Sequence[MediaEntry],
    media_included: bool,
    counts: Mapping[str, int],
    kind: str = "collection",
    scope: Mapping[str, Any] | None = None,
    generator: str = "fsrs-cards",
    set_block: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    manifest: dict[str, Any] = {
        "format": ARCHIVE_FORMAT,
        "format_version": ARCHIVE_FORMAT_VERSION,
        "schema_version": schema_version,
        "exported_at": exported_at,
        "mode": mode,
        "kind": kind,
        "scope": dict(scope) if scope is not None else None,
        "generator": generator,
        "media": {
            "included": media_included,
            "referenced_count": len(media),
            "included_count": sum(1 for entry in media if entry.path),
            "bytes": sum(entry.byte_size for entry in media if entry.path),
            "unreferenced_excluded": True,
        },
        "counts": dict(counts),
        "sections": [
            {
                "name": meta.name,
                "part": meta.part,
                "parts": meta.parts,
                "path": meta.path,
                "records": meta.records,
                "bytes": meta.bytes,
                "sha256": meta.sha256,
            }
            for meta in sections
        ],
        "media_files": [
            {
                "media_id": str(entry.media_id),
                "path": entry.path,
                "sha256": entry.sha256,
                "bytes": entry.byte_size,
                "mime_type": entry.mime_type,
                "original_name": entry.original_name,
                "description": entry.description,
                "created_at": (
                    entry.created_at.astimezone(UTC).isoformat()
                    if entry.created_at is not None
                    else None
                ),
                "width": entry.width,
                "height": entry.height,
                "duration_ms": entry.duration_ms,
                "tags": list(entry.tags),
            }
            for entry in media
        ],
    }
    if set_block is not None:
        manifest["set"] = dict(set_block)
    return manifest


def write_manifest(
    archive: zipfile.ZipFile,
    manifest: Mapping[str, Any],
) -> None:
    data = json.dumps(
        manifest,
        ensure_ascii=False,
        indent=2,
        sort_keys=True,
    ).encode("utf-8")
    archive.writestr("manifest.json", data, compress_type=zipfile.ZIP_DEFLATED)


def parse_manifest(payload: Any, *, supported_schema: int) -> ParsedManifest:
    if not isinstance(payload, Mapping):
        raise ValueError("manifest.json must be a JSON object.")
    if payload.get("format") != ARCHIVE_FORMAT:
        raise ValueError("The file is not a fsrs-cards archive.")
    version = payload.get("format_version")
    if (
        not isinstance(version, int)
        or isinstance(version, bool)
        or version < 1
    ):
        raise ValueError("manifest.json has no valid format_version.")
    if version > ARCHIVE_FORMAT_VERSION:
        raise ValueError(
            f"Archive format version {version} is newer than this app supports."
        )
    schema = payload.get("schema_version")
    if not isinstance(schema, int) or isinstance(schema, bool):
        raise ValueError("manifest.json has no valid schema_version.")
    if schema > supported_schema:
        raise ValueError(
            f"Archive schema version {schema} is newer than this app supports."
        )
    if schema < MIN_ARCHIVE_SCHEMA_VERSION:
        raise ValueError(
            f"Archive schema version {schema} is older than the supported "
            f"minimum of {MIN_ARCHIVE_SCHEMA_VERSION}."
        )
    mode = payload.get("mode")
    if mode not in ("full", "fresh"):
        raise ValueError("manifest.json mode must be 'full' or 'fresh'.")
    kind = payload.get("kind", "collection")
    if kind not in ARCHIVE_KINDS:
        raise ValueError("manifest.json has an invalid archive kind.")
    scope = payload.get("scope")
    if scope is not None and not isinstance(scope, Mapping):
        raise ValueError("manifest.json has an invalid scope.")
    if kind != "collection" and scope is None:
        raise ValueError(
            "a deck/notes archive manifest must declare a scope."
        )
    exported_at = payload.get("exported_at")
    if not isinstance(exported_at, str) or not exported_at:
        raise ValueError("manifest.json has no exported_at timestamp.")

    raw_media = payload.get("media")
    media_included = bool(
        raw_media.get("included", True) if isinstance(raw_media, Mapping) else True
    )

    sections: list[SectionMeta] = []
    raw_sections = payload.get("sections")
    if not isinstance(raw_sections, list):
        raise ValueError("manifest.json has no sections array.")
    for item in raw_sections:
        if not isinstance(item, Mapping):
            raise ValueError("manifest.json has an invalid section entry.")
        name = item.get("name")
        part = item.get("part")
        parts = item.get("parts")
        path = item.get("path")
        records = item.get("records")
        size = item.get("bytes")
        sha = item.get("sha256")
        if (
            not isinstance(name, str)
            or not isinstance(part, int)
            or not isinstance(parts, int)
            or not isinstance(path, str)
            or not isinstance(records, int)
            or not isinstance(size, int)
            or not isinstance(sha, str)
            or not 1 <= part <= parts
        ):
            raise ValueError("manifest.json has an invalid section entry.")
        if name not in SECTION_NAMES and name not in LEGACY_SECTION_NAMES:
            raise ValueError(f"Unknown archive section {name!r}.")
        sections.append(
            SectionMeta(
                name=name,
                part=part,
                parts=parts,
                path=path,
                records=records,
                bytes=size,
                sha256=sha,
            )
        )
    _validate_parts(sections)

    raw_counts = payload.get("counts")
    counts = {
        str(key): int(value)
        for key, value in raw_counts.items()
        if isinstance(value, int) and not isinstance(value, bool)
    } if isinstance(raw_counts, Mapping) else {}

    media: list[MediaEntry] = []
    raw_media_files = payload.get("media_files")
    if raw_media_files is not None and not isinstance(raw_media_files, list):
        raise ValueError("manifest.json media_files must be an array.")
    for item in raw_media_files or []:
        if not isinstance(item, Mapping):
            raise ValueError("manifest.json has an invalid media entry.")
        try:
            media_id = UUID(str(item["media_id"]))
            sha = str(item["sha256"])
            byte_size = int(item["bytes"])
            mime_type = str(item["mime_type"])
            original_name = str(item.get("original_name") or "media")
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError("manifest.json has an invalid media entry.") from exc
        path = item.get("path")
        if path is not None and not isinstance(path, str):
            raise ValueError("manifest.json has an invalid media path.")
        tags = item.get("tags") or []
        media.append(
            MediaEntry(
                media_id=media_id,
                path=path,
                sha256=sha,
                byte_size=byte_size,
                mime_type=mime_type,
                original_name=original_name,
                description=(
                    str(item["description"])
                    if item.get("description") is not None
                    else None
                ),
                created_at=_parse_instant(item.get("created_at")),
                width=_optional_int(item.get("width")),
                height=_optional_int(item.get("height")),
                duration_ms=_optional_int(item.get("duration_ms")),
                tags=tuple(str(tag) for tag in tags if str(tag).strip()),
            )
        )

    warnings: list[str] = []
    if not media_included:
        warnings.append("The archive does not include media bytes.")
    split_set = parse_set_block(payload.get("set"))
    if split_set is not None and kind == "collection":
        raise ValueError(
            "whole-collection archives cannot be split into a set yet."
        )
    if mode == "full":
        declared = {meta.name for meta in sections}
        for name in REQUIRED_FULL_SECTIONS:
            if name not in declared and counts.get(name, 0) > 0:
                raise ValueError(
                    f"Full archive is missing its {name!r} section."
                )
    return ParsedManifest(
        format_version=version,
        schema_version=schema,
        exported_at=exported_at,
        mode=_mode(mode),
        kind=str(kind),
        scope=dict(scope) if isinstance(scope, Mapping) else None,
        media_included=media_included,
        sections=tuple(sections),
        media=tuple(media),
        counts=counts,
        warnings=tuple(warnings),
        split_set=split_set,
    )


def _mode(value: str) -> Literal["full", "fresh"]:
    return "fresh" if value == "fresh" else "full"


def _validate_parts(sections: Sequence[SectionMeta]) -> None:
    grouped: dict[str, list[SectionMeta]] = {}
    for meta in sections:
        grouped.setdefault(meta.name, []).append(meta)
    for name, items in grouped.items():
        parts = {item.parts for item in items}
        if len(parts) != 1:
            raise ValueError(f"Section {name!r} has inconsistent part counts.")
        expected = set(range(1, next(iter(parts)) + 1))
        actual = {item.part for item in items}
        if actual != expected:
            raise ValueError(f"Section {name!r} has missing parts.")


def _parse_instant(value: Any) -> datetime | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("Invalid timestamp in manifest.json.")
    parsed = datetime.fromisoformat(value)
    return parsed.replace(tzinfo=UTC) if parsed.tzinfo is None else parsed


def _optional_int(value: Any) -> int | None:
    if value is None:
        return None
    if not isinstance(value, int) or isinstance(value, bool):
        raise ValueError("Invalid integer in manifest.json.")
    return value
