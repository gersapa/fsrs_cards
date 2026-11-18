"""Shared ZIP safety helpers for the transfer containers.

`.fszc` and `.fsz` are both ZIP containers, and both must reject the same
structural hazards before they read any content: oversized archives, too many
entries, path traversal, duplicate names, encrypted entries and suspicious
compression ratios. This module owns those checks so the two importers cannot
drift.
"""

from __future__ import annotations

import json
import re
import zipfile
from collections.abc import Callable, Mapping
from typing import Any, BinaryIO

ALLOWED_COMPRESSION = frozenset({zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED})
_PATH_PATTERN = re.compile(r"^[A-Za-z0-9._/-]+$")

Fail = Callable[[str], Exception]


def open_zip(
    fileobj: BinaryIO,
    *,
    size_limit: int,
    fail: Fail,
    too_large: Callable[[int], Exception] | None = None,
) -> tuple[zipfile.ZipFile, int]:
    """Open a ZIP after checking that it is non-empty and within the size cap."""
    fileobj.seek(0, 2)
    size = fileobj.tell()
    fileobj.seek(0)
    if size == 0:
        raise fail("The container is empty.")
    if size > size_limit:
        if too_large is not None:
            raise too_large(size_limit)
        raise fail(f"The container is larger than the {size_limit}-byte limit.")
    try:
        archive = zipfile.ZipFile(fileobj)
    except zipfile.BadZipFile as exc:
        raise fail("The file is not a valid ZIP container.") from exc
    return archive, size


def collect_entries(
    archive: zipfile.ZipFile,
    *,
    max_entries: int,
    max_uncompressed: int,
    max_ratio: int,
    fail: Fail,
) -> dict[str, zipfile.ZipInfo]:
    """Validate every file entry and return them keyed by name."""
    infos: dict[str, zipfile.ZipInfo] = {}
    uncompressed = 0
    entries = 0
    for info in archive.infolist():
        if info.is_dir():
            continue
        entries += 1
        if entries > max_entries:
            raise fail(f"The container has more than {max_entries} entries.")
        name = info.filename
        if "\\" in name or "\x00" in name:
            raise fail(f"Invalid entry name: {name!r}.")
        if ignored_name(name):
            continue
        if unsafe_entry(name):
            raise fail(f"Unsafe entry name: {name!r}.")
        if info.flag_bits & (0x1 | 0x40):
            raise fail(f"Encrypted entry is not supported: {name!r}.")
        if info.compress_type not in ALLOWED_COMPRESSION:
            raise fail(
                f"Unsupported compression for {name!r}; use store or deflate."
            )
        if info.file_size < 0 or info.compress_size < 0:
            raise fail(f"Invalid entry size for {name!r}.")
        uncompressed += info.file_size
        if uncompressed > max_uncompressed:
            raise fail(
                f"The container expands beyond the {max_uncompressed}-byte limit."
            )
        if (
            info.compress_size > 0
            and info.file_size > 1024 * 1024
            and info.file_size / info.compress_size > max_ratio
        ):
            raise fail(f"Suspicious compression ratio for {name!r}.")
        if name in infos:
            raise fail(f"Duplicate entry name: {name!r}.")
        infos[name] = info
    if not infos:
        raise fail("The container has no files.")
    return infos


def root_prefix(infos: Mapping[str, zipfile.ZipInfo], *, fail: Fail) -> str:
    """Find the single optional top-level folder that wraps the whole archive."""
    if "manifest.json" in infos:
        return ""
    candidates = [
        name
        for name in infos
        if name.endswith("/manifest.json") and name.count("/") == 1
    ]
    if len(candidates) != 1:
        raise fail(
            "The container must contain manifest.json at its root or inside one "
            "top-level folder."
        )
    prefix = candidates[0][: -len("manifest.json")]
    if any(not name.startswith(prefix) for name in infos):
        raise fail("The container mixes entries from different top-level folders.")
    return prefix


def ignored_name(name: str) -> bool:
    return "__MACOSX/" in name or name.endswith(".DS_Store")


def unsafe_entry(name: str) -> bool:
    if name.startswith("/") or ":" in name:
        return True
    return any(part in ("", ".", "..") for part in name.split("/"))


def safe_relative(value: str) -> bool:
    if not value or not _PATH_PATTERN.match(value):
        return False
    if any(part in ("", ".", "..") for part in value.split("/")):
        return False
    return True


def read_json(
    archive: zipfile.ZipFile,
    info: zipfile.ZipInfo,
    limit: int,
) -> Any:
    """Read a bounded UTF-8 JSON entry, raising ``ValueError`` on bad content."""
    if info.file_size > limit:
        raise ValueError(f"{info.filename!r} is larger than the {limit}-byte limit.")
    try:
        data = archive.read(info)
    except (zipfile.BadZipFile, RuntimeError) as exc:
        raise ValueError(f"{info.filename!r} could not be read: {exc}") from exc
    try:
        return json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError(f"{info.filename!r} is not valid UTF-8 JSON.") from exc
