"""Staged, atomic split-set import.

All parts are uploaded to a temporary staging folder and validated against the
``parts`` table in ``part01`` before any database write. The commit combines the
parts into one logical container/archive and runs the normal import once.
"""

from __future__ import annotations

import hashlib
import io
import json
import shutil
import tempfile
import threading
import time
import zipfile
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from typing import Any, BinaryIO

from fsrs_core.kernel.ids import UserId

from . import archive as fmt
from .errors import ArchiveFormatError, ContainerFormatError, ImportValidationError
from .fszc import FSZC_FORMAT
from .set_manifest import SplitSetPart, parse_set_block

_ARCHIVE_FORMAT = fmt.ARCHIVE_FORMAT
_SET = "set"


@dataclass(frozen=True, slots=True)
class SetBegin:
    set_id: str
    format: str
    part_count: int
    parts: tuple[SplitSetPart, ...]


@dataclass(frozen=True, slots=True)
class SetState:
    set_id: str
    staged: tuple[str, ...]
    missing: tuple[str, ...]
    complete: bool


@dataclass
class _Staged:
    user_id: str
    set_id: str
    format: str
    archive_name: str
    part_count: int
    expected: tuple[SplitSetPart, ...]
    directory: Path
    parts: dict[int, Path] = field(default_factory=dict)
    created_at: float = 0.0

    def expected_part(self, part: int) -> SplitSetPart:
        return self.expected[part - 1]


def _manifest_payload(path: Path) -> tuple[dict[str, Any], zipfile.ZipFile]:
    try:
        archive = zipfile.ZipFile(path)
    except zipfile.BadZipFile as exc:
        raise ImportValidationError("the set part is not a valid ZIP.") from exc
    try:
        name = next(
            (
                item
                for item in archive.namelist()
                if item == "manifest.json"
                or item.endswith("/manifest.json")
            ),
            None,
        )
        if name is None:
            raise ImportValidationError("the set part has no manifest.json.")
        payload = json.loads(archive.read(name))
    except (KeyError, json.JSONDecodeError) as exc:
        raise ImportValidationError(
            "the set part manifest could not be read."
        ) from exc
    if not isinstance(payload, dict):
        raise ImportValidationError("the set part manifest must be an object.")
    return payload, archive


class SetImportRegistry:
    """Thread-safe, user-scoped staging for split sets."""

    def __init__(
        self,
        *,
        retain_seconds: float = 3600.0,
        max_sets: int = 16,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._sets: dict[tuple[str, str], _Staged] = {}
        self._lock = threading.Lock()
        self._retain_seconds = retain_seconds
        self._max_sets = max_sets
        self._clock = clock

    def begin(
        self, user_id: UserId, fileobj: BinaryIO, filename: str | None
    ) -> SetBegin:
        staging = Path(tempfile.mkdtemp(prefix="fsrs-set-"))
        path = staging / (PurePosixPath(filename or "part01").name or "part01")
        _copy(fileobj, path)
        try:
            payload, archive = _manifest_payload(path)
            archive.close()
            fmt_name = payload.get("format")
            if fmt_name == FSZC_FORMAT:
                set_format = "fszc"
            elif fmt_name == _ARCHIVE_FORMAT:
                kind = payload.get("kind", "collection")
                if kind == "collection":
                    raise ImportValidationError(
                        "whole-collection archives cannot be split yet."
                    )
                set_format = "fszd"
            else:
                raise ImportValidationError(
                    f"unsupported set part format {fmt_name!r}."
                )
            split = parse_set_block(payload.get(_SET))
            if split is None:
                raise ImportValidationError(
                    "the part has no split-set block."
                )
            if not split.is_first or not split.parts:
                raise ImportValidationError(
                    "begin needs part01 with the parts table."
                )
            expected = split.parts
            first = expected[0]
            if first.sha256 != "0" * 64 and _sha256(path) != first.sha256:
                raise ImportValidationError(
                    "part01 does not match its SHA-256."
                )
            state = _Staged(
                user_id=str(user_id),
                set_id=split.set_id,
                format=set_format,
                archive_name=split.archive_name,
                part_count=split.part_count,
                expected=expected,
                directory=staging,
                created_at=self._clock(),
            )
            state.parts[1] = path
            with self._lock:
                self._prune()
                self._sets[(str(user_id), split.set_id)] = state
            return SetBegin(
                set_id=split.set_id,
                format=set_format,
                part_count=split.part_count,
                parts=expected,
            )
        except BaseException:
            shutil.rmtree(staging, ignore_errors=True)
            raise

    def add_part(
        self,
        user_id: UserId,
        set_id: str,
        fileobj: BinaryIO,
        filename: str | None,
    ) -> SetState:
        state = self._require(user_id, set_id)
        path = state.directory / (PurePosixPath(filename or "part").name or "part")
        _copy(fileobj, path)
        try:
            payload, archive = _manifest_payload(path)
            archive.close()
            split = parse_set_block(payload.get(_SET))
            if split is None:
                raise ImportValidationError(
                    "the part has no split-set block."
                )
            if split.set_id != state.set_id or split.part_count != state.part_count:
                raise ImportValidationError(
                    "the part belongs to a different set."
                )
            if split.part == 1:
                raise ImportValidationError("part01 is the begin upload.")
            expected = state.expected_part(split.part)
            if path.name != PurePosixPath(expected.name).name:
                raise ImportValidationError(
                    f"expected {expected.name!r}, got {path.name!r}."
                )
            if path.stat().st_size != expected.size:
                raise ImportValidationError(
                    f"{expected.name} has the wrong size."
                )
            if _sha256(path) != expected.sha256:
                raise ImportValidationError(
                    f"{expected.name} has the wrong SHA-256."
                )
            with self._lock:
                state.parts[split.part] = path
            return self.state(user_id, set_id)
        except BaseException:
            path.unlink(missing_ok=True)
            raise

    def state(self, user_id: UserId, set_id: str) -> SetState:
        state = self._require(user_id, set_id)
        staged = tuple(
            state.expected_part(part).name
            for part in range(1, state.part_count + 1)
            if part in state.parts
        )
        missing = tuple(
            state.expected_part(part).name
            for part in range(1, state.part_count + 1)
            if part not in state.parts
        )
        return SetState(
            set_id=set_id,
            staged=staged,
            missing=missing,
            complete=not missing,
        )

    def combined(self, user_id: UserId, set_id: str) -> tuple[str, BinaryIO]:
        state = self._require(user_id, set_id)
        if len(state.parts) != state.part_count:
            raise ImportValidationError(
                "upload every part before committing the set."
            )
        ordered = [state.parts[index] for index in range(1, state.part_count + 1)]
        if state.format == "fszc":
            return state.format, _combine_container(ordered)
        return state.format, _combine_archive(ordered)

    def delete(self, user_id: UserId, set_id: str) -> None:
        with self._lock:
            state = self._sets.pop((str(user_id), set_id), None)
        if state is not None:
            shutil.rmtree(state.directory, ignore_errors=True)

    def _require(self, user_id: UserId, set_id: str) -> _Staged:
        with self._lock:
            self._prune()
            state = self._sets.get((str(user_id), set_id))
        if state is None:
            raise ImportValidationError(
                "the set id is unknown or expired."
            )
        return state

    def _prune(self) -> None:
        now = self._clock()
        stale = [
            key
            for key, state in self._sets.items()
            if now - state.created_at > self._retain_seconds
        ]
        for key in stale:
            state = self._sets.pop(key)
            shutil.rmtree(state.directory, ignore_errors=True)
        while len(self._sets) > self._max_sets:
            oldest = min(self._sets.items(), key=lambda item: item[1].created_at)[0]
            state = self._sets.pop(oldest)
            shutil.rmtree(state.directory, ignore_errors=True)


def _copy(fileobj: BinaryIO, path: Path) -> None:
    fileobj.seek(0)
    with path.open("wb") as stream:
        shutil.copyfileobj(fileobj, stream, 1024 * 1024)


def _sha256(path: Path) -> str:
    hasher = hashlib.sha256()
    with path.open("rb") as stream:
        while True:
            chunk = stream.read(1024 * 1024)
            if not chunk:
                break
            hasher.update(chunk)
    return hasher.hexdigest()


def _part_entries(path: Path) -> tuple[dict[str, Any], dict[str, bytes]]:
    """Return the manifest and the relative entries of one staged part."""
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        manifest_name = next(
            (
                item
                for item in names
                if item == "manifest.json"
                or item.endswith("/manifest.json")
            ),
            None,
        )
        if manifest_name is None:
            raise ContainerFormatError("a set part has no manifest.json.")
        prefix = manifest_name[: -len("manifest.json")]
        payload = json.loads(archive.read(manifest_name))
        entries = {
            name[len(prefix) :]: archive.read(name)
            for name in names
            if name.startswith(prefix) and name != manifest_name
        }
    if not isinstance(payload, dict):
        raise ContainerFormatError("a set part manifest must be an object.")
    return payload, entries


def _combine_container(parts: Sequence[Path]) -> BinaryIO:
    base_manifest: dict[str, Any] | None = None
    note_type: bytes | None = None
    records: list[tuple[str, bytes]] = []
    media: dict[str, tuple[bytes, Mapping[str, Any]]] = {}
    for index, path in enumerate(parts, start=1):
        manifest, entries = _part_entries(path)
        if manifest.get("format") != FSZC_FORMAT:
            raise ContainerFormatError("mixed set part formats.")
        if index == 1:
            base_manifest = dict(manifest)
            note_type = entries.get("note_type.json")
            if note_type is None:
                raise ContainerFormatError("part01 has no note_type.json.")
        elif entries.get("note_type.json") != note_type:
            raise ContainerFormatError(
                "set parts carry different note types."
            )
        for name in sorted(entries):
            if name.startswith("records/") and name.endswith(".json"):
                records.append((name, entries[name]))
        for item in manifest.get("media", []) or []:
            if not isinstance(item, Mapping):
                continue
            media_path = item.get("path")
            if not isinstance(media_path, str):
                continue
            data = entries.get(media_path)
            if data is None:
                raise ContainerFormatError(
                    f"media {media_path!r} is missing from a part."
                )
            existing = media.get(media_path)
            if existing is not None and existing[0] != data:
                raise ContainerFormatError(
                    f"media {media_path!r} differs between parts."
                )
            media[media_path] = (data, item)

    if base_manifest is None:
        raise ContainerFormatError("the set has no parts.")
    combined_manifest = {
        key: value
        for key, value in base_manifest.items()
        if key not in {"set", "media", "record_count", "generator"}
    }
    combined_manifest["record_count"] = len(records)
    combined_manifest["media"] = [
        dict(item) for _data, item in media.values()
    ]
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(combined_manifest))
        if note_type is not None:
            archive.writestr("note_type.json", note_type)
        for index, (_name, data) in enumerate(records, start=1):
            archive.writestr(f"records/{index:04d}.json", data)
        for media_path, (data, _item) in media.items():
            archive.writestr(media_path, data)
    buffer.seek(0)
    return buffer


def _combine_archive(parts: Sequence[Path]) -> BinaryIO:
    base_manifest: dict[str, Any] | None = None
    rows_by_section: dict[str, list[dict[str, Any]]] = {}
    media_files: dict[str, tuple[bytes, Mapping[str, Any]]] = {}
    for index, path in enumerate(parts, start=1):
        manifest, entries = _part_entries(path)
        if manifest.get("format") != _ARCHIVE_FORMAT:
            raise ArchiveFormatError("mixed set part formats.")
        if index == 1:
            base_manifest = dict(manifest)
        sections = manifest.get("sections") or []
        for item in sections:
            if not isinstance(item, Mapping):
                continue
            name = item.get("name")
            rel_path = item.get("path")
            if not isinstance(name, str) or not isinstance(rel_path, str):
                continue
            data = entries.get(rel_path)
            if data is None:
                raise ArchiveFormatError(
                    f"section {rel_path!r} is missing from a part."
                )
            decoded = json.loads(data)
            if not isinstance(decoded, list):
                raise ArchiveFormatError("a section is not a JSON array.")
            bucket = rows_by_section.setdefault(name, [])
            for row in decoded:
                if isinstance(row, dict) and row not in bucket:
                    bucket.append(row)
        for item in manifest.get("media_files", []) or []:
            if not isinstance(item, Mapping):
                continue
            rel_path = item.get("path")
            if not isinstance(rel_path, str):
                continue
            data = entries.get(rel_path)
            if data is None:
                raise ArchiveFormatError(
                    f"media {rel_path!r} is missing from a part."
                )
            media_files.setdefault(rel_path, (data, item))

    if base_manifest is None:
        raise ArchiveFormatError("the set has no parts.")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        section_metas: list[fmt.SectionMeta] = []
        for name, rows in rows_by_section.items():
            section_metas.extend(fmt.write_sections(archive, name, rows))
        for rel_path, (data, _item) in media_files.items():
            archive.writestr(rel_path, data)
        combined = {
            key: value
            for key, value in base_manifest.items()
            if key not in {"set", "sections", "media_files"}
        }
        combined["sections"] = [
            {
                "name": meta.name,
                "part": meta.part,
                "parts": meta.parts,
                "path": meta.path,
                "records": meta.records,
                "bytes": meta.bytes,
                "sha256": meta.sha256,
            }
            for meta in section_metas
        ]
        combined["media_files"] = [
            dict(item) for _data, item in media_files.values()
        ]
        combined["counts"] = {
            name: len(rows) for name, rows in rows_by_section.items()
        }
        fmt.write_manifest(archive, combined)
    buffer.seek(0)
    return buffer
