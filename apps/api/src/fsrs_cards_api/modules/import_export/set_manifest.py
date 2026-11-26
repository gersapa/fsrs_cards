"""The optional split-set block shared by `.fszc` and `.fszd` manifests.

Every part carries the identity/count fields; only ``part01`` carries the full
``parts`` table. The table is authoritative for sibling resolution and integrity
checks, so there is no sidecar file.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

SET_FORMAT = "fsrs-cards-split-set"
SET_VERSION = 1
MAX_SET_PARTS = 200
_PART_NAME = "part"


@dataclass(frozen=True, slots=True)
class SplitSetPart:
    name: str
    size: int
    sha256: str
    notes: int = 0
    cards: int = 0
    media_count: int = 0
    media_bytes: int = 0


@dataclass(frozen=True, slots=True)
class SplitSet:
    set_id: str
    archive_name: str
    part: int
    part_count: int
    parts: tuple[SplitSetPart, ...] = field(default_factory=tuple)

    @property
    def is_first(self) -> bool:
        return self.part == 1


def parse_set_block(payload: Any) -> SplitSet | None:
    if payload is None:
        return None
    if not isinstance(payload, Mapping):
        raise ValueError("manifest.json set must be an object.")
    if payload.get("format") != SET_FORMAT:
        raise ValueError("manifest.json has an invalid set format.")
    version = payload.get("version")
    if version != SET_VERSION:
        raise ValueError(
            f"Unsupported split-set version {version!r}."
        )
    try:
        set_id = str(UUID(str(payload["set_id"])))
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("manifest.json set needs a UUID set_id.") from exc
    archive_name = payload.get("archive_name")
    if not isinstance(archive_name, str) or not archive_name.strip():
        raise ValueError("manifest.json set needs an archive_name.")
    part = payload.get("part")
    part_count = payload.get("part_count")
    if (
        not isinstance(part, int)
        or isinstance(part, bool)
        or not isinstance(part_count, int)
        or isinstance(part_count, bool)
        or not 1 <= part <= part_count <= MAX_SET_PARTS
    ):
        raise ValueError("manifest.json set has invalid part numbering.")

    raw_parts = payload.get("parts")
    parts: list[SplitSetPart] = []
    if raw_parts is not None:
        if part != 1:
            raise ValueError("only part01 may carry the parts table.")
        if not isinstance(raw_parts, list) or len(raw_parts) != part_count:
            raise ValueError("the set parts table must list every part.")
        for index, item in enumerate(raw_parts):
            if not isinstance(item, Mapping):
                raise ValueError("the set parts table has an invalid entry.")
            name = item.get("name")
            size = item.get("size")
            sha = item.get("sha256")
            if (
                not isinstance(name, str)
                or not name
                or "/" in name
                or "\\" in name
                or ":" in name
                or name in (".", "..")
                or not isinstance(size, int)
                or isinstance(size, bool)
                or (index > 0 and size <= 0)
                or not isinstance(sha, str)
                or len(sha) != 64
                or any(char not in "0123456789abcdefABCDEF" for char in sha)
                or (index > 0 and sha == "0" * 64)
            ):
                raise ValueError(
                    "the set parts table has an invalid entry."
                )
            parts.append(
                SplitSetPart(
                    name=name,
                    size=size,
                    sha256=sha,
                    notes=_int(item.get("notes")),
                    cards=_int(item.get("cards")),
                    media_count=_int(item.get("media_count")),
                    media_bytes=_int(item.get("media_bytes")),
                )
            )
        names = [entry.name for entry in parts]
        if len(set(names)) != len(names):
            raise ValueError("the set parts table has duplicate names.")
    return SplitSet(
        set_id=set_id,
        archive_name=archive_name.strip(),
        part=part,
        part_count=part_count,
        parts=tuple(parts),
    )


def build_set_block(
    set_id: str,
    archive_name: str,
    part: int,
    part_count: int,
    parts: Sequence[SplitSetPart] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "format": SET_FORMAT,
        "version": SET_VERSION,
        "set_id": str(UUID(set_id)),
        "archive_name": archive_name,
        "part": part,
        "part_count": part_count,
    }
    if parts is not None:
        if part != 1:
            raise ValueError("only part01 may carry the parts table.")
        payload["parts"] = [
            {
                "name": entry.name,
                "size": entry.size,
                "sha256": entry.sha256,
                "notes": entry.notes,
                "cards": entry.cards,
                "media_count": entry.media_count,
                "media_bytes": entry.media_bytes,
            }
            for entry in parts
        ]
    return payload


def _int(value: Any) -> int:
    return int(value) if isinstance(value, int) and not isinstance(value, bool) else 0
