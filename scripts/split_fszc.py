"""Split a large `.fszc` container into independent stored ZIP volumes.

Each part is a complete, valid `.fszc` under the part-size cap, so the existing
importer can read it without any set protocol. A small ``<base>.fszc-set.json``
describes the parts for the workbench's grouped preview.

Design notes:
- Media is already compressed, so media entries are written with ``ZIP_STORED``;
  manifest and record JSON use ``ZIP_DEFLATED``. The goal is fast storage.
- A 4,000,000,000-byte part is a Zip64 archive; ``zipfile`` handles it with
  ``allowZip64=True``.
- The script is stdlib-only so it can parse sources larger than the importer's
  per-container caps. A backend test checks its constants against ``fszc.py``.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import uuid
import zipfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

FSZC_FORMAT = "fsrs-cards-container"
FSZC_FORMAT_VERSION = 3
MIN_FSZC_FORMAT_VERSION = 2
MAX_CONTAINER_BYTES = 4_000_000_000
MAX_UNCOMPRESSED_BYTES = 6 * 1024 * 1024 * 1024
MAX_ENTRIES = 20_000
MAX_RECORDS = 10_000
MAX_MANIFEST_BYTES = 1024 * 1024
MAX_RECORD_JSON_BYTES = 1024 * 1024
MAX_COMPRESSION_RATIO = 1_000

DEFAULT_PART_SIZE = 4_000_000_000
MIN_PART_SIZE = 64 * 1024
MAX_SET_PARTS = 99
SAFETY_MARGIN = 1024 * 1024
SOURCE_MAX_ENTRIES = 1_000_000
SOURCE_MAX_RECORDS = 100_000
ZIP64_LIMIT = 2_147_483_647
CHUNK_BYTES = 1024 * 1024
FIXED_DATE_TIME = (1980, 1, 1, 0, 0, 0)
GENERATOR = "split_fszc.py"
SET_FORMAT = "fsrs-cards-split-set"
SET_FORMAT_VERSION = 1

_ASSET_PATTERN = re.compile(r"asset:([A-Za-z0-9._/-]+)")
_SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")
_PATH_PATTERN = re.compile(r"^[A-Za-z0-9._/-]+$")
_ALLOWED_COMPRESSION = frozenset({zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED})
_PART_NAME = re.compile(r"^.+\.part\d+\.fszc$")


class SplitError(Exception):
    exit_code = 1


class UsageError(SplitError):
    exit_code = 2


class OversizedRecordError(SplitError):
    exit_code = 3


class OutputExistsError(SplitError):
    exit_code = 4


class VerificationError(SplitError):
    exit_code = 5


@dataclass(frozen=True, slots=True)
class SourceMedia:
    path: str
    sha256: str
    byte_size: int
    mime_type: str | None
    info: zipfile.ZipInfo


@dataclass(frozen=True, slots=True)
class SourceRecord:
    filename: str
    size: int
    asset_paths: tuple[str, ...]
    info: zipfile.ZipInfo


@dataclass(frozen=True, slots=True)
class Source:
    path: Path
    base: str
    format_version: int
    note_type: str
    qbank_id: str
    year: str
    deck_path: str | None
    note_type_bytes: bytes
    created_at: str | None
    records: tuple[SourceRecord, ...]
    media: dict[str, SourceMedia]
    root_prefix: str
    warnings: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class VolumePlan:
    records: tuple[SourceRecord, ...]
    media: tuple[str, ...]
    manifest: bytes
    estimated_size: int
    uncompressed: int
    media_bytes: int


@dataclass(frozen=True, slots=True)
class PartResult:
    name: str
    path: Path
    size: int
    sha256: str
    record_count: int
    media_count: int
    media_bytes: int


@dataclass(frozen=True, slots=True)
class SplitResult:
    source: Path
    output_dir: Path
    part_size: int
    parts: tuple[PartResult, ...]
    manifest_path: Path | None
    plans: tuple[VolumePlan, ...]
    warnings: tuple[str, ...]
    dry_run: bool

    def as_dict(self) -> dict[str, Any]:
        return {
            "source": str(self.source),
            "output_dir": str(self.output_dir),
            "part_size": self.part_size,
            "dry_run": self.dry_run,
            "manifest": None
            if self.manifest_path is None
            else str(self.manifest_path),
            "warnings": list(self.warnings),
            "parts": [
                {
                    "name": part.name,
                    "path": str(part.path),
                    "size": part.size,
                    "sha256": part.sha256,
                    "record_count": part.record_count,
                    "media_count": part.media_count,
                    "media_bytes": part.media_bytes,
                }
                for part in self.parts
            ],
            "planned_parts": [
                {
                    "record_count": len(plan.records),
                    "media_count": len(plan.media),
                    "estimated_size": plan.estimated_size,
                }
                for plan in self.plans
            ],
        }


# --- Source validation -----------------------------------------------------


def _ignored_name(name: str) -> bool:
    return "__MACOSX/" in name or name.endswith(".DS_Store")


def _unsafe_entry(name: str) -> bool:
    if name.startswith("/") or ":" in name:
        return True
    return any(part in ("", ".", "..") for part in name.split("/"))


def _safe_relative(value: str) -> bool:
    if not value or not _PATH_PATTERN.match(value):
        return False
    return all(part not in ("", ".", "..") for part in value.split("/"))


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


def _root_prefix(infos: dict[str, zipfile.ZipInfo]) -> str:
    if "manifest.json" in infos:
        return ""
    candidates = [
        name
        for name in infos
        if name.endswith("/manifest.json") and name.count("/") == 1
    ]
    if len(candidates) != 1:
        raise SplitError(
            "The source must contain manifest.json at its root or inside one "
            "top-level folder."
        )
    prefix = candidates[0][: -len("manifest.json")]
    if any(not name.startswith(prefix) for name in infos):
        raise SplitError(
            "The source mixes entries from different top-level folders."
        )
    return prefix


def _read_json(
    archive: zipfile.ZipFile, info: zipfile.ZipInfo, limit: int
) -> Any:
    if info.file_size > limit:
        raise SplitError(
            f"{info.filename!r} is larger than the {limit}-byte limit."
        )
    try:
        data = archive.read(info)
    except (zipfile.BadZipFile, RuntimeError) as exc:
        raise SplitError(f"{info.filename!r} could not be read: {exc}") from exc
    try:
        return json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise SplitError(
            f"{info.filename!r} is not valid UTF-8 JSON."
        ) from exc


def _manifest(
    payload: Any,
) -> tuple[dict[str, Any], int, list[dict[str, Any]], str | None]:
    if not isinstance(payload, dict):
        raise SplitError("manifest.json must be a JSON object.")
    if payload.get("format") != FSZC_FORMAT:
        raise SplitError(
            f"Unsupported container format {payload.get('format')!r}."
        )
    version = payload.get("format_version")
    if not isinstance(version, int) or isinstance(version, bool):
        raise SplitError("manifest.json has no numeric format_version.")
    if version < MIN_FSZC_FORMAT_VERSION:
        raise SplitError(f"Unsupported container version {version}.")
    if version > FSZC_FORMAT_VERSION:
        raise SplitError(f"Unsupported container version {version}.")

    qbank_id = payload.get("qbank_id")
    if not isinstance(qbank_id, str) or not qbank_id.strip():
        raise SplitError("manifest.json must declare qbank_id.")
    raw_year = payload.get("year")
    if isinstance(raw_year, bool) or not isinstance(raw_year, (str, int)):
        raise SplitError("manifest.json must declare a four-digit year.")
    year = str(raw_year).strip()
    if len(year) != 4 or not year.isdigit():
        raise SplitError("manifest.json must declare a four-digit year.")
    note_type = payload.get("note_type")
    if note_type != "note_type.json":
        raise SplitError(
            "manifest.json note_type must name 'note_type.json'."
        )
    deck_path = payload.get("deck_path")
    if deck_path is not None and not isinstance(deck_path, str):
        raise SplitError("deck_path must be a string.")
    source = payload.get("source")
    if source is not None and not isinstance(source, str):
        raise SplitError("source must be a string.")

    record_count = payload.get("record_count")
    if (
        not isinstance(record_count, int)
        or isinstance(record_count, bool)
        or not 1 <= record_count <= SOURCE_MAX_RECORDS
    ):
        raise SplitError(
            "manifest.json must declare a record_count between 1 and "
            f"{SOURCE_MAX_RECORDS}."
        )

    raw_media = payload.get("media", [])
    if not isinstance(raw_media, list):
        raise SplitError("manifest.json media must be a list.")
    media: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw_media:
        if not isinstance(item, dict):
            raise SplitError("Each media entry must be an object.")
        path = item.get("path")
        if not isinstance(path, str) or not _is_media_name(path):
            raise SplitError(f"Invalid media path {path!r}.")
        if path in seen:
            raise SplitError(f"Duplicate media path {path!r}.")
        seen.add(path)
        sha256 = item.get("sha256")
        if not isinstance(sha256, str) or not _SHA256_PATTERN.match(sha256):
            raise SplitError(
                f"Media entry {path!r} needs a lowercase SHA-256."
            )
        byte_size = item.get("byte_size")
        if byte_size is not None and (
            not isinstance(byte_size, int)
            or isinstance(byte_size, bool)
            or byte_size < 0
        ):
            raise SplitError(
                f"Media entry {path!r} has an invalid byte_size."
            )
        mime_type = item.get("mime_type")
        if mime_type is not None and not isinstance(mime_type, str):
            raise SplitError(
                f"Media entry {path!r} has an invalid mime_type."
            )
        media.append(
            {
                "path": path,
                "sha256": sha256,
                "byte_size": byte_size,
                "mime_type": mime_type,
            }
        )

    created_at = payload.get("created_at")
    if created_at is not None and not isinstance(created_at, str):
        raise SplitError("created_at must be a string.")
    header = {
        "format_version": version,
        "qbank_id": qbank_id.strip(),
        "year": year,
        "note_type": "note_type.json",
        "deck_path": deck_path,
        "source": source,
    }
    return header, record_count, media, created_at


def _record_assets(
    archive: zipfile.ZipFile,
    info: zipfile.ZipInfo,
) -> tuple[tuple[str, ...], bool]:
    """Return asset paths and whether the record itself is parseable."""
    if info.file_size > MAX_RECORD_JSON_BYTES:
        return (), False
    try:
        payload = json.loads(archive.read(info).decode("utf-8"))
    except (zipfile.BadZipFile, RuntimeError, UnicodeDecodeError, json.JSONDecodeError):
        return (), False
    if not isinstance(payload, dict):
        return (), False
    fields = payload.get("fields")
    if not isinstance(fields, dict) or not fields:
        return (), False
    for name, value in fields.items():
        if (
            not isinstance(name, str)
            or not name.strip()
            or not isinstance(value, str)
        ):
            return (), False
    paths = tuple(
        sorted(set(_ASSET_PATTERN.findall("\n".join(fields.values()))))
    )
    return paths, True


def parse_source(path: Path, archive: zipfile.ZipFile) -> Source:
    infos: dict[str, zipfile.ZipInfo] = {}
    entries = 0
    for info in archive.infolist():
        if info.is_dir():
            continue
        entries += 1
        if entries > SOURCE_MAX_ENTRIES:
            raise SplitError(
                f"The source has more than {SOURCE_MAX_ENTRIES} entries."
            )
        name = info.filename
        if "\\" in name or "\x00" in name:
            raise SplitError(f"Invalid entry name: {name!r}.")
        if _ignored_name(name):
            continue
        if _unsafe_entry(name):
            raise SplitError(f"Unsafe entry name: {name!r}.")
        if info.flag_bits & (0x1 | 0x40):
            raise SplitError(f"Encrypted entry is not supported: {name!r}.")
        if info.compress_type not in _ALLOWED_COMPRESSION:
            raise SplitError(
                f"Unsupported compression for {name!r}; use store or deflate."
            )
        if info.file_size < 0 or info.compress_size < 0:
            raise SplitError(f"Invalid entry size for {name!r}.")
        if (
            info.compress_size > 0
            and info.file_size > 1024 * 1024
            and info.file_size / info.compress_size > MAX_COMPRESSION_RATIO
        ):
            raise SplitError(f"Suspicious compression ratio for {name!r}.")
        if name in infos:
            raise SplitError(f"Duplicate entry name: {name!r}.")
        infos[name] = info

    prefix = _root_prefix(infos)
    manifest_name = f"{prefix}manifest.json"
    if manifest_name not in infos:
        raise SplitError("The source has no manifest.json.")
    hint, record_count, raw_media, created_at = _manifest(
        _read_json(archive, infos[manifest_name], MAX_MANIFEST_BYTES)
    )
    note_type_name = f"{prefix}note_type.json"
    note_type_info = infos.get(note_type_name)
    if note_type_info is None:
        raise SplitError("The source has no note_type.json.")
    if note_type_info.file_size > MAX_MANIFEST_BYTES:
        raise SplitError("note_type.json is larger than the manifest limit.")
    note_type_bytes = archive.read(note_type_info)

    media: dict[str, SourceMedia] = {}
    for item in raw_media:
        name = f"{prefix}{item['path']}"
        info = infos.get(name)
        if info is None:
            raise SplitError(f"Media entry {item['path']!r} is missing.")
        if item["byte_size"] is not None and info.file_size != item["byte_size"]:
            raise SplitError(
                f"Media entry {item['path']!r} does not match its byte_size."
            )
        media[item["path"]] = SourceMedia(
            path=item["path"],
            sha256=item["sha256"],
            byte_size=info.file_size,
            mime_type=item["mime_type"],
            info=info,
        )

    record_infos: list[tuple[str, zipfile.ZipInfo]] = []
    for name, info in infos.items():
        if not name.startswith(prefix):
            continue
        relative = name[len(prefix) :]
        if _is_record_name(relative):
            record_infos.append((relative, info))
    record_infos.sort(key=lambda pair: pair[0])
    if len(record_infos) != record_count:
        raise SplitError(
            "manifest.json declares "
            f"{record_count} records but the source has {len(record_infos)}."
        )

    warnings: list[str] = []
    records: list[SourceRecord] = []
    referenced: set[str] = set()
    for relative, info in record_infos:
        paths, valid = _record_assets(archive, info)
        if not valid:
            warnings.append(
                f"Record {relative!r} is not structurally valid; it is copied "
                "as-is so the importer can report it."
            )
        for asset in paths:
            if asset not in media:
                raise SplitError(
                    f"Record {relative!r} references unknown media {asset!r}."
                )
        referenced.update(paths)
        records.append(
            SourceRecord(
                filename=relative,
                size=info.file_size,
                asset_paths=paths,
                info=info,
            )
        )

    unreferenced = sorted(set(media) - referenced)
    if unreferenced:
        dropped_bytes = sum(media[path].byte_size for path in unreferenced)
        warnings.append(
            f"Dropped {len(unreferenced)} unreferenced media "
            f"({dropped_bytes:,} bytes): {', '.join(unreferenced[:5])}"
            + ("…" if len(unreferenced) > 5 else "")
        )
    for rel in sorted(referenced):
        mime = media[rel].mime_type or ""
        limit = None
        if mime.startswith("image/"):
            limit = 10 * 1024 * 1024
        elif mime.startswith("audio/"):
            limit = 80 * 1024 * 1024
        elif mime.startswith("video/"):
            limit = 250 * 1024 * 1024
        if limit is not None and media[rel].byte_size > limit:
            warnings.append(
                f"Media {rel!r} is {media[rel].byte_size:,} bytes, above its "
                f"{limit // (1024 * 1024)} MB import cap; the importer will "
                "reject it."
            )

    return Source(
        path=path,
        base=_base_name(path),
        format_version=int(hint["format_version"]),
        note_type=str(hint["note_type"]),
        qbank_id=str(hint["qbank_id"]),
        year=str(hint["year"]),
        deck_path=(
            str(hint["deck_path"]) if hint.get("deck_path") else None
        ),
        note_type_bytes=note_type_bytes,
        created_at=created_at,
        records=tuple(records),
        media=media,
        root_prefix=prefix,
        warnings=tuple(warnings),
    )


# --- Planning --------------------------------------------------------------


def _manifest_bytes(
    source: Source,
    records: Sequence[SourceRecord],
    media_paths: Sequence[str],
    *,
    set_block: dict[str, Any] | None = None,
) -> bytes:
    media_list = [
        {
            "path": path,
            "sha256": source.media[path].sha256,
            "byte_size": source.media[path].byte_size,
            **(
                {"mime_type": source.media[path].mime_type}
                if source.media[path].mime_type is not None
                else {}
            ),
        }
        for path in media_paths
    ]
    payload: dict[str, Any] = {
        "format": FSZC_FORMAT,
        "format_version": source.format_version,
        "qbank_id": source.qbank_id,
        "year": source.year,
        "note_type": "note_type.json",
        "record_count": len(records),
        "media": media_list,
        "generator": GENERATOR,
    }
    if source.deck_path:
        payload["deck_path"] = source.deck_path
    if source.created_at is not None:
        payload["created_at"] = source.created_at
    if set_block is not None:
        payload["set"] = set_block
    return (
        json.dumps(payload, indent=2, sort_keys=True).encode("utf-8") + b"\n"
    )


def _entry_overhead(name: str, data_size: int) -> int:
    encoded = len(name.encode("utf-8"))
    local = 30 + encoded + (20 if data_size > ZIP64_LIMIT else 0)
    central = 46 + encoded + 28  # reserve a Zip64 extra for offsets
    return local + central


def _record_estimate(record: SourceRecord) -> int:
    return _entry_overhead(record.filename, record.size) + record.size


def _media_estimate(media: SourceMedia) -> int:
    return _entry_overhead(media.path, media.byte_size) + media.byte_size


def build_plan(
    source: Source, records: Sequence[SourceRecord]
) -> VolumePlan:
    media_paths = tuple(
        sorted({path for record in records for path in record.asset_paths})
    )
    manifest = _manifest_bytes(source, records, media_paths)
    estimated = 22 + 56 + 20
    estimated += _entry_overhead("manifest.json", len(manifest)) + len(manifest)
    estimated += (
        _entry_overhead("note_type.json", len(source.note_type_bytes))
        + len(source.note_type_bytes)
    )
    uncompressed = len(manifest) + len(source.note_type_bytes)
    media_bytes = 0
    for record in records:
        estimated += _record_estimate(record)
        uncompressed += record.size
    for path in media_paths:
        media = source.media[path]
        estimated += _media_estimate(media)
        uncompressed += media.byte_size
        media_bytes += media.byte_size
    return VolumePlan(
        records=tuple(records),
        media=media_paths,
        manifest=manifest,
        estimated_size=estimated,
        uncompressed=uncompressed,
        media_bytes=media_bytes,
    )


def _safety(part_size: int) -> int:
    """Leave room for header/central-directory estimates."""
    return min(SAFETY_MARGIN, max(4 * 1024, part_size // 100))


def _fits(plan: VolumePlan, part_size: int) -> bool:
    return (
        plan.estimated_size <= part_size - _safety(part_size)
        and plan.uncompressed <= MAX_UNCOMPRESSED_BYTES
        and len(plan.records) <= MAX_RECORDS
        and 1 + len(plan.records) + len(plan.media) + 1 <= MAX_ENTRIES
        and len(plan.manifest) <= MAX_MANIFEST_BYTES
    )


def _raise_oversized(
    source: Source, record: SourceRecord, part_size: int
) -> None:
    media = [source.media[path] for path in record.asset_paths]
    required = _record_estimate(record) + sum(
        _media_estimate(item) for item in media
    )
    largest = max((item.byte_size for item in media), default=0)
    raise OversizedRecordError(
        f"Record {record.filename!r} needs about {required:,} bytes "
        f"({len(media)} media, largest {largest:,} bytes), which does not fit "
        f"the {part_size:,}-byte part size. Raise --part-size (maximum "
        f"{MAX_CONTAINER_BYTES:,}) or split that record manually."
    )


def plan_volumes(source: Source, part_size: int) -> tuple[VolumePlan, ...]:
    pending = list(source.records)
    volumes: list[VolumePlan] = []
    while pending:
        chosen: list[SourceRecord] = []
        media: set[str] = set()
        estimate = 22 + 56 + 20
        safety = _safety(part_size)
        for record in pending:
            new_media = [
                path for path in record.asset_paths if path not in media
            ]
            addition = _record_estimate(record) + sum(
                _media_estimate(source.media[path]) for path in new_media
            )
            addition += 120 + sum(80 + len(path) for path in new_media)
            if chosen and estimate + addition > part_size - safety:
                break
            if not chosen and estimate + addition > part_size - safety:
                _raise_oversized(source, record, part_size)
            chosen.append(record)
            media.update(new_media)
            estimate += addition
            if (
                len(chosen) >= MAX_RECORDS
                or 1 + len(chosen) + len(media) + 1 >= MAX_ENTRIES
            ):
                break

        if not chosen:
            _raise_oversized(source, pending[0], part_size)

        while chosen:
            plan = build_plan(source, chosen)
            if _fits(plan, part_size):
                break
            chosen.pop()
        if not chosen:
            _raise_oversized(source, pending[0], part_size)
        if len(volumes) >= MAX_SET_PARTS:
            raise SplitError(
                f"The source needs more than {MAX_SET_PARTS} parts; use a "
                "larger --part-size."
            )
        volumes.append(plan)
        pending = pending[len(chosen) :]
    return tuple(volumes)


# --- Writing and verification ---------------------------------------------


def _zipinfo(name: str, compress_type: int) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(name, date_time=FIXED_DATE_TIME)
    info.compress_type = compress_type
    info.external_attr = 0o644 << 16
    info.create_system = 0
    return info


def write_part(
    source_archive: zipfile.ZipFile,
    source: Source,
    plan: VolumePlan,
    path: Path,
    part_size: int,
    manifest_bytes: bytes,
) -> None:
    with zipfile.ZipFile(
        path,
        "w",
        compression=zipfile.ZIP_STORED,
        allowZip64=True,
        compresslevel=6,
    ) as out:
        out.writestr(
            _zipinfo("manifest.json", zipfile.ZIP_DEFLATED), manifest_bytes
        )
        out.writestr(
            _zipinfo("note_type.json", zipfile.ZIP_DEFLATED),
            source.note_type_bytes,
        )
        for record in plan.records:
            with source_archive.open(record.info, "r") as src, out.open(
                _zipinfo(record.filename, zipfile.ZIP_DEFLATED), "w"
            ) as dst:
                shutil.copyfileobj(src, dst, CHUNK_BYTES)
        for relative in plan.media:
            media = source.media[relative]
            with source_archive.open(media.info, "r") as src, out.open(
                _zipinfo(relative, zipfile.ZIP_STORED), "w"
            ) as dst:
                hasher = hashlib.sha256()
                while True:
                    chunk = src.read(CHUNK_BYTES)
                    if not chunk:
                        break
                    hasher.update(chunk)
                    dst.write(chunk)
                if hasher.hexdigest() != media.sha256:
                    raise SplitError(
                        f"Media {relative!r} does not match its SHA-256."
                    )
    if path.stat().st_size > part_size:
        raise VerificationError(
            f"{path.name} exceeded the {part_size:,}-byte part size."
        )


def _sha256_file(path: Path) -> str:
    hasher = hashlib.sha256()
    with path.open("rb") as stream:
        while True:
            chunk = stream.read(CHUNK_BYTES)
            if not chunk:
                break
            hasher.update(chunk)
    return hasher.hexdigest()


def verify_part(
    path: Path, source: Source, plan: VolumePlan, part_size: int
) -> None:
    if path.stat().st_size > part_size:
        raise VerificationError(
            f"{path.name} exceeds the {part_size:,}-byte part size."
        )
    try:
        with zipfile.ZipFile(path) as archive:
            if archive.testzip() is not None:
                raise VerificationError(f"{path.name} failed its CRC check.")
            names = set(archive.namelist())
            expected = (
                {"manifest.json", "note_type.json"}
                | {record.filename for record in plan.records}
                | set(plan.media)
            )
            if names != expected:
                raise VerificationError(
                    f"{path.name} has unexpected entries."
                )
            manifest_info = archive.getinfo("manifest.json")
            if manifest_info.compress_type != zipfile.ZIP_DEFLATED:
                raise VerificationError(
                    f"{path.name} manifest.json must be deflated."
                )
            payload = json.loads(archive.read(manifest_info))
            if payload.get("record_count") != len(plan.records):
                raise VerificationError(
                    f"{path.name} has the wrong record_count."
                )
            if len(payload.get("media", [])) != len(plan.media):
                raise VerificationError(
                    f"{path.name} has the wrong media count."
                )
            for relative in plan.media:
                info = archive.getinfo(relative)
                if info.compress_type != zipfile.ZIP_STORED:
                    raise VerificationError(
                        f"{path.name}: {relative} must be stored."
                    )
                hasher = hashlib.sha256()
                with archive.open(info) as stream:
                    while True:
                        chunk = stream.read(CHUNK_BYTES)
                        if not chunk:
                            break
                        hasher.update(chunk)
                if hasher.hexdigest() != source.media[relative].sha256:
                    raise VerificationError(
                        f"{path.name}: {relative} failed its SHA-256."
                    )
            for record in plan.records:
                if (
                    archive.getinfo(record.filename).compress_type
                    != zipfile.ZIP_DEFLATED
                ):
                    raise VerificationError(
                        f"{path.name}: {record.filename} must be deflated."
                    )
    except zipfile.BadZipFile as exc:
        raise VerificationError(f"{path.name} is not a valid ZIP.") from exc


def _part_name(base: str, index: int) -> str:
    return f"{base}.part{index:02d}.fszc"


def _base_name(path: Path) -> str:
    name = path.name
    if name.lower().endswith(".fszc"):
        name = name[:-5]
    else:
        name = path.stem
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip(" .")
    return name or "container"


def _set_block(
    set_id: str,
    source: Source,
    *,
    part: int,
    part_count: int,
    parts: Sequence[PartResult] | None = None,
) -> dict[str, Any]:
    block: dict[str, Any] = {
        "format": SET_FORMAT,
        "version": SET_FORMAT_VERSION,
        "set_id": set_id,
        "archive_name": source.base,
        "part": part,
        "part_count": part_count,
    }
    if parts is not None:
        block["parts"] = [
            {
                "name": entry.name,
                "size": entry.size,
                "sha256": entry.sha256,
                "notes": entry.record_count,
                "cards": 0,
                "media_count": entry.media_count,
                "media_bytes": entry.media_bytes,
            }
            for entry in parts
        ]
    return block


def _set_id(source: Source, part_size: int) -> str:
    signature = "|".join(record.filename for record in source.records)
    return str(
        uuid.uuid5(
            uuid.NAMESPACE_URL,
            f"{source.base}:{part_size}:{signature}",
        )
    )


def split(
    source_path: Path,
    *,
    part_size: int = DEFAULT_PART_SIZE,
    output_dir: Path | None = None,
    force: bool = False,
    dry_run: bool = False,
    verify: bool = True,
) -> SplitResult:
    if not MIN_PART_SIZE <= part_size <= MAX_CONTAINER_BYTES:
        raise UsageError(
            "--part-size must be between "
            f"{MIN_PART_SIZE:,} and {MAX_CONTAINER_BYTES:,} bytes."
        )
    if not source_path.is_file():
        raise SplitError(f"The source does not exist: {source_path}")
    base = _base_name(source_path)
    destination = output_dir or source_path.parent / f"{base}.fszc-set"

    try:
        source_archive = zipfile.ZipFile(source_path, "r")
    except zipfile.BadZipFile as exc:
        raise SplitError(f"{source_path} is not a valid ZIP container.") from exc

    with source_archive:
        source = parse_source(source_path, source_archive)
        plans = plan_volumes(source, part_size)
        part_count = len(plans)
        names = [_part_name(base, index) for index in range(1, part_count + 1)]
        finals = [destination / name for name in names]
        if not force and any(path.exists() for path in finals):
            raise OutputExistsError(
                f"{destination} already contains a set; use --force to replace it."
            )
        if dry_run:
            return SplitResult(
                source=source_path,
                output_dir=destination,
                part_size=part_size,
                parts=(),
                manifest_path=None,
                plans=plans,
                warnings=source.warnings,
                dry_run=True,
            )

        destination.mkdir(parents=True, exist_ok=True)
        temps = [destination / f".{name}.tmp" for name in names]
        for temp in temps:
            temp.unlink(missing_ok=True)
        set_id = _set_id(source, part_size)
        results: dict[int, PartResult] = {}
        try:
            # Siblings 2..N first; part01 carries the table and is written last.
            for index in range(2, part_count + 1):
                plan = plans[index - 1]
                block = _set_block(
                    set_id,
                    source,
                    part=index,
                    part_count=part_count,
                )
                manifest = _manifest_bytes(
                    source,
                    plan.records,
                    plan.media,
                    set_block=block,
                )
                write_part(
                    source_archive,
                    source,
                    plan,
                    temps[index - 1],
                    part_size,
                    manifest,
                )
                if verify:
                    verify_part(
                        temps[index - 1], source, plan, part_size
                    )
                results[index] = PartResult(
                    name=names[index - 1],
                    path=finals[index - 1],
                    size=temps[index - 1].stat().st_size,
                    sha256=_sha256_file(temps[index - 1]),
                    record_count=len(plan.records),
                    media_count=len(plan.media),
                    media_bytes=plan.media_bytes,
                )

            first_plan = plans[0]
            results[1] = PartResult(
                name=names[0],
                path=finals[0],
                size=0,
                sha256="0" * 64,
                record_count=len(first_plan.records),
                media_count=len(first_plan.media),
                media_bytes=first_plan.media_bytes,
            )
            table = [results[index] for index in range(1, part_count + 1)]
            first_block = _set_block(
                set_id,
                source,
                part=1,
                part_count=part_count,
                parts=table,
            )
            first_manifest = _manifest_bytes(
                source,
                first_plan.records,
                first_plan.media,
                set_block=first_block,
            )
            write_part(
                source_archive,
                source,
                first_plan,
                temps[0],
                part_size,
                first_manifest,
            )
            if verify:
                verify_part(temps[0], source, first_plan, part_size)
            results[1] = PartResult(
                name=names[0],
                path=finals[0],
                size=temps[0].stat().st_size,
                sha256=_sha256_file(temps[0]),
                record_count=len(first_plan.records),
                media_count=len(first_plan.media),
                media_bytes=first_plan.media_bytes,
            )
            parts = tuple(results[index] for index in range(1, part_count + 1))
            if force:
                for stale in destination.iterdir():
                    if (
                        stale.is_file()
                        and _PART_NAME.match(stale.name)
                        and stale.name not in names
                    ):
                        stale.unlink()
            for temp, final in zip(temps, finals, strict=True):
                os.replace(temp, final)
        except BaseException:
            for temp in temps:
                temp.unlink(missing_ok=True)
            raise

    return SplitResult(
        source=source_path,
        output_dir=destination,
        part_size=part_size,
        parts=parts,
        manifest_path=None,
        plans=plans,
        warnings=source.warnings,
        dry_run=False,
    )


# --- CLI -------------------------------------------------------------------


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Split a .fszc container into independent stored ZIP volumes "
            "under 4 GB, plus a set manifest."
        )
    )
    parser.add_argument("source", type=Path)
    parser.add_argument(
        "--part-size",
        type=int,
        default=DEFAULT_PART_SIZE,
        help=(
            "maximum bytes per part "
            f"(default and maximum {DEFAULT_PART_SIZE:,})"
        ),
    )
    parser.add_argument("--output-dir", type=Path, default=None)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument(
        "--no-verify",
        action="store_true",
        help="skip the full re-read of every written part",
    )
    parser.add_argument("--json", action="store_true")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        result = split(
            args.source,
            part_size=args.part_size,
            output_dir=args.output_dir,
            force=args.force,
            dry_run=args.dry_run,
            verify=not args.no_verify,
        )
    except SplitError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return exc.exit_code
    except (OSError, zipfile.BadZipFile) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    for warning in result.warnings:
        print(f"warning: {warning}", file=sys.stderr)
    if args.json:
        print(json.dumps(result.as_dict(), indent=2))
        return 0
    if result.dry_run:
        print(
            f"Would split {result.source} into {len(result.plans)} part(s) "
            f"in {result.output_dir}"
        )
        for index, plan in enumerate(result.plans, 1):
            print(
                f"  {_part_name(result.source.stem, index)}: "
                f"{len(plan.records)} records, "
                f"{len(plan.media)} media, about {plan.estimated_size:,} bytes"
            )
        return 0
    for part in result.parts:
        print(
            f"wrote {part.name}: {part.size:,} bytes, "
            f"{part.record_count} records, {part.media_count} media"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
