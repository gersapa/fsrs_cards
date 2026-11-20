"""Split a deck/subdeck `.fszd` archive into independent parts.

Each part is a complete, valid `.fszd`, so the existing importer can read it
without a set protocol. A small ``<base>.fszd-set.json`` describes the parts for
the workbench's grouped import.

The splitter partitions at note boundaries. Shared tables (note types, decks,
presets, settings, tags, user-global preferences, weight profiles, capacity
observations) are repeated in every part; cards, logs, card actions,
presentations, groups, sessions, and plans travel with the notes they belong
to. Cross-part groups, sessions, plans, and assistant proposal batches are
omitted with a warning because they cannot be split safely.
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

FSZD_FORMAT = "fsrs-cards-archive"
FSZD_FORMAT_VERSION = 1
FSZD_KINDS = {"deck", "notes"}
SET_FORMAT = "fsrs-cards-split-set"
SET_FORMAT_VERSION = 1
GENERATOR = "split_fszd.py"

DEFAULT_PART_SIZE = 4_000_000_000
MIN_PART_SIZE = 64 * 1024
MAX_SET_PARTS = 99
SAFETY_MARGIN = 1024 * 1024
MAX_SECTION_BYTES = 256 * 1024 * 1024
MAX_MANIFEST_BYTES = 8 * 1024 * 1024
MAX_COMPRESSION_RATIO = 1_000
CHUNK_RECORDS = 5_000
FIXED_DATE_TIME = (1980, 1, 1, 0, 0, 0)
PART_NAME = re.compile(r"^.+\.part\d+\.fszd$")
MEDIA_REF = re.compile(
    r"(?<![A-Za-z0-9])media:"
    r"([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
    r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12})",
    re.IGNORECASE,
)

SHARED_SECTIONS = (
    "note_types",
    "note_type_prefs",
    "presets",
    "preset_options",
    "preset_optimizations",
    "user_settings",
    "decks",
    "tags",
    "priority_labels",
    "retention_options",
    "review_rating_keys",
    "browser_settings",
    "suggestion_settings",
    "weight_profiles",
    "revision_capacity_observations",
)

NOTE_SECTIONS = ("notes", "note_options", "card_definitions")
CARD_SECTIONS = (
    "cards",
    "card_priorities",
    "review_logs",
    "card_flags",
    "card_suspensions",
    "card_burials",
    "card_schedule_changes",
    "card_presentations",
)
CROSS_SECTIONS = (
    "groups",
    "review_sessions",
    "review_session_items",
    "revision_plans",
    "revision_plan_versions",
    "revision_plan_days",
    "revision_planned_reviews",
    "revision_plan_adjustments",
    "assistant_proposal_batches",
    "assistant_proposal_items",
    "assistant_proposal_events",
)

KNOWN_SECTIONS = frozenset(
    (*SHARED_SECTIONS, *NOTE_SECTIONS, *CARD_SECTIONS, *CROSS_SECTIONS, "card_presentation_options")
)


class SplitError(Exception):
    exit_code = 1


class UsageError(SplitError):
    exit_code = 2


class OversizedNoteError(SplitError):
    exit_code = 3


class OutputExistsError(SplitError):
    exit_code = 4


class VerificationError(SplitError):
    exit_code = 5


@dataclass(frozen=True, slots=True)
class SourceMedia:
    media_id: str
    path: str
    sha256: str
    byte_size: int
    mime_type: str
    original_name: str
    entry: dict[str, Any]


@dataclass(frozen=True, slots=True)
class Source:
    path: Path
    base: str
    manifest: dict[str, Any]
    sections: dict[str, list[dict[str, Any]]]
    media: dict[str, SourceMedia]
    root_prefix: str
    warnings: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class PartPlan:
    notes: tuple[dict[str, Any], ...]
    media_ids: frozenset[str]
    estimated_size: int
    note_count: int


@dataclass(frozen=True, slots=True)
class PartResult:
    name: str
    path: Path
    size: int
    sha256: str
    notes: int
    cards: int
    review_logs: int
    media_count: int
    media_bytes: int


@dataclass(frozen=True, slots=True)
class SplitResult:
    source: Path
    output: Path
    manifest: Path | None
    parts: tuple[PartResult, ...]
    warnings: tuple[str, ...]

    def as_dict(self) -> dict[str, Any]:
        return {
            "source": str(self.source),
            "output": str(self.output),
            "manifest": None if self.manifest is None else str(self.manifest),
            "parts": [
                {
                    "name": part.name,
                    "bytes": part.size,
                    "sha256": part.sha256,
                    "notes": part.notes,
                    "cards": part.cards,
                    "review_logs": part.review_logs,
                    "media_count": part.media_count,
                    "media_bytes": part.media_bytes,
                }
                for part in self.parts
            ],
            "warnings": list(self.warnings),
        }


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _safe_entry(name: str) -> None:
    if (
        not name
        or name.startswith("/")
        or name.startswith("\\")
        or "\\" in name
        or "\x00" in name
        or ".." in Path(name).parts
        or re.match(r"^[A-Za-z]:", name)
    ):
        raise SplitError(f"Unsafe archive entry {name!r}.")


def _root_prefix(names: Sequence[str]) -> tuple[str, list[str]]:
    roots = {name.split("/", 1)[0] for name in names if name != "manifest.json" and "/" in name}
    if "manifest.json" in names:
        return "", list(names)
    if len(roots) != 1:
        raise SplitError("The archive must have manifest.json at its root or in one folder.")
    root = next(iter(roots)) + "/"
    if not all(name.startswith(root) for name in names):
        raise SplitError("The archive has mixed roots.")
    return root, [name[len(root) :] for name in names]


def _read_json(archive: zipfile.ZipFile, name: str, *, limit: int) -> Any:
    info = archive.getinfo(name)
    if info.file_size > limit:
        raise SplitError(f"{name!r} exceeds the size limit.")
    data = archive.read(info)
    try:
        return json.loads(data)
    except json.JSONDecodeError as exc:
        raise SplitError(f"{name!r} is not valid JSON.") from exc


def parse_source(path: Path) -> Source:
    if path.suffix.lower() != ".fszd":
        raise UsageError("The source must be a .fszd archive.")
    try:
        archive = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as exc:
        raise SplitError(f"Could not open {path.name}: {exc}") from exc
    with archive:
        names: list[str] = []
        seen: set[str] = set()
        for info in archive.infolist():
            if info.is_dir():
                continue
            _safe_entry(info.filename)
            if info.filename in seen:
                raise SplitError(f"Duplicate archive entry {info.filename!r}.")
            seen.add(info.filename)
            if info.flag_bits & 0x1:
                raise SplitError("Encrypted archives are not supported.")
            if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                raise SplitError("Only stored or deflated entries are supported.")
            if info.compress_size and info.file_size / info.compress_size > MAX_COMPRESSION_RATIO:
                raise SplitError("An entry has a suspicious compression ratio.")
            names.append(info.filename)
        root, relative = _root_prefix(names)
        relative_set = set(relative)
        if "manifest.json" not in relative_set:
            raise SplitError("The archive has no manifest.json.")
        manifest = _read_json(archive, root + "manifest.json", limit=MAX_MANIFEST_BYTES)
        if not isinstance(manifest, dict):
            raise SplitError("manifest.json must be a JSON object.")
        if manifest.get("format") != FSZD_FORMAT:
            raise SplitError("The source is not a fsrs-cards archive.")
        if manifest.get("format_version") != FSZD_FORMAT_VERSION:
            raise SplitError("Unsupported archive format version.")
        if manifest.get("kind") not in FSZD_KINDS:
            raise SplitError("The source is not a deck/notes archive.")
        section_entries = manifest.get("sections")
        if not isinstance(section_entries, list):
            raise SplitError("manifest.json has no sections list.")
        sections: dict[str, list[dict[str, Any]]] = {}
        for meta in section_entries:
            if not isinstance(meta, dict):
                raise SplitError("Invalid section entry.")
            name = meta.get("name")
            rel_path = meta.get("path")
            records = meta.get("records")
            size = meta.get("bytes")
            sha = meta.get("sha256")
            if (
                not isinstance(name, str)
                or not isinstance(rel_path, str)
                or not isinstance(records, int)
                or not isinstance(size, int)
                or not isinstance(sha, str)
            ):
                raise SplitError("Invalid section entry.")
            if name not in KNOWN_SECTIONS:
                raise SplitError(f"Unknown archive section {name!r}; update split_fszd.py.")
            if rel_path not in relative_set:
                raise SplitError(f"Section {name!r} is missing.")
            if size > MAX_SECTION_BYTES:
                raise SplitError(f"Section {name!r} is too large.")
            data = archive.read(root + rel_path)
            if len(data) != size or _sha256_bytes(data) != sha:
                raise SplitError(f"Section {name!r} failed its checksum.")
            value = json.loads(data)
            if not isinstance(value, list):
                raise SplitError(f"Section {name!r} must be a JSON array.")
            sections.setdefault(name, []).extend(row for row in value if isinstance(row, dict))
        media_files = manifest.get("media_files") or []
        if not isinstance(media_files, list):
            raise SplitError("manifest.json media_files must be a list.")
        media: dict[str, SourceMedia] = {}
        warnings: list[str] = []
        for item in media_files:
            if not isinstance(item, dict):
                raise SplitError("Invalid media entry.")
            media_id = item.get("media_id")
            rel_path = item.get("path")
            sha = item.get("sha256")
            size = item.get("bytes")
            if (
                not isinstance(media_id, str)
                or not isinstance(sha, str)
                or not isinstance(size, int)
            ):
                raise SplitError("Invalid media entry.")
            if rel_path is None:
                warnings.append(f"Media {media_id} has no bytes in the source.")
                media[media_id.lower()] = SourceMedia(
                    media_id,
                    "",
                    sha,
                    size,
                    str(item.get("mime_type") or ""),
                    str(item.get("original_name") or "media"),
                    item,
                )
                continue
            if not isinstance(rel_path, str) or rel_path not in relative_set:
                raise SplitError(f"Media {rel_path!r} is missing.")
            data = archive.read(root + rel_path)
            if len(data) != size or _sha256_bytes(data) != sha:
                raise SplitError(f"Media {rel_path!r} failed its checksum.")
            media[media_id.lower()] = SourceMedia(
                media_id,
                rel_path,
                sha,
                size,
                str(item.get("mime_type") or ""),
                str(item.get("original_name") or "media"),
                item,
            )
    return Source(
        path=path,
        base=_base_name(path),
        manifest=manifest,
        sections=sections,
        media=media,
        root_prefix=root,
        warnings=tuple(warnings),
    )


def _base_name(path: Path) -> str:
    base = path.name
    if base.lower().endswith(".fszd"):
        base = base[:-5]
    base = re.sub(r'[<>:"/\\|?*]', "_", base).strip(" .")
    return base[:80] or "deck"


def _media_refs(value: Any) -> set[str]:
    found: set[str] = set()
    if isinstance(value, str):
        found.update(match.group(1).lower() for match in MEDIA_REF.finditer(value))
    elif isinstance(value, dict):
        for item in value.values():
            found.update(_media_refs(item))
    elif isinstance(value, list):
        for item in value:
            found.update(_media_refs(item))
    return found


def _index(source: Source) -> dict[str, Any]:
    sections = source.sections
    notes = sections.get("notes", [])
    definitions = sections.get("card_definitions", [])
    cards_by_note: dict[str, list[str]] = {}
    definitions_by_note: dict[str, list[dict[str, Any]]] = {}
    for definition in definitions:
        note_id = str(definition.get("note_id") or "")
        card_id = str(definition.get("fsrs_card_id") or "")
        if note_id:
            definitions_by_note.setdefault(note_id, []).append(definition)
        if note_id and card_id:
            cards_by_note.setdefault(note_id, []).append(card_id)
    by_note = {str(row.get("note_id")): row for row in notes if row.get("note_id")}
    options_by_note: dict[str, list[dict[str, Any]]] = {}
    for row in sections.get("note_options", []):
        options_by_note.setdefault(str(row.get("note_id") or ""), []).append(row)
    by_card: dict[str, dict[str, list[dict[str, Any]]]] = {}
    for name in CARD_SECTIONS:
        for row in sections.get(name, []):
            by_card.setdefault(name, {}).setdefault(str(row.get("card_id") or ""), []).append(row)
    presentations_by_card: dict[str, list[str]] = {}
    for row in sections.get("card_presentations", []):
        presentations_by_card.setdefault(str(row.get("card_id") or ""), []).append(
            str(row.get("presentation_id") or "")
        )
    presentation_options: dict[str, list[dict[str, Any]]] = {}
    for row in sections.get("card_presentation_options", []):
        presentation_options.setdefault(str(row.get("presentation_id") or ""), []).append(row)
    return {
        "notes": by_note,
        "cards_by_note": cards_by_note,
        "definitions_by_note": definitions_by_note,
        "options_by_note": options_by_note,
        "by_card": by_card,
        "presentations_by_card": presentations_by_card,
        "presentation_options": presentation_options,
    }


def _note_closure(
    source: Source,
    index: dict[str, Any],
    note: dict[str, Any],
) -> tuple[dict[str, list[dict[str, Any]]], set[str], int]:
    note_id = str(note.get("note_id") or "")
    cards = index["cards_by_note"].get(note_id, [])
    closure: dict[str, list[dict[str, Any]]] = {
        "notes": [note],
        "note_options": index["options_by_note"].get(note_id, []),
        "card_definitions": index["definitions_by_note"].get(note_id, []),
    }
    for name in CARD_SECTIONS:
        row_map = index["by_card"].get(name, {})
        closure[name] = [row for card in cards for row in row_map.get(card, [])]
    presentation_ids = [
        presentation_id
        for card in cards
        for presentation_id in index["presentations_by_card"].get(card, [])
    ]
    closure["card_presentation_options"] = [
        row
        for presentation_id in presentation_ids
        for row in index["presentation_options"].get(presentation_id, [])
    ]
    media_ids = _media_refs(note.get("fields") or {})
    for row in closure["note_options"]:
        media_ids.update(_media_refs(row.get("text") or ""))
    for row in closure["card_presentation_options"]:
        media_ids.update(_media_refs(row.get("text") or ""))
    media_bytes = sum(
        source.media[media_id].byte_size for media_id in media_ids if media_id in source.media
    )
    size = len(json.dumps(closure, ensure_ascii=False, separators=(",", ":"))) + media_bytes
    return closure, media_ids, size


def _margin(part_size: int) -> int:
    return min(SAFETY_MARGIN, max(4096, part_size // 16))


def plan_parts(source: Source, part_size: int) -> tuple[list[PartPlan], tuple[str, ...]]:
    index = _index(source)
    notes = sorted(index["notes"].values(), key=lambda row: str(row.get("note_id") or ""))
    if not notes:
        raise SplitError("The source archive has no notes to split.")
    shared_size = sum(
        len(
            json.dumps(
                source.sections.get(name, []),
                ensure_ascii=False,
                separators=(",", ":"),
                sort_keys=True,
            ).encode("utf-8")
        )
        for name in SHARED_SECTIONS
    )
    margin = _margin(part_size)
    budget = part_size - margin - shared_size
    if budget <= 0:
        raise SplitError(
            "The shared section data is larger than the part size; increase --part-size."
        )
    closures: list[tuple[dict[str, list[dict[str, Any]]], set[str], int]] = []
    for note in notes:
        closure, media_ids, size = _note_closure(source, index, note)
        if size > budget:
            raise OversizedNoteError(
                "A note closure is larger than the part size; increase --part-size."
            )
        closures.append((closure, media_ids, size))
    plans: list[PartPlan] = []
    current: list[dict[str, Any]] = []
    current_media: set[str] = set()
    current_size = shared_size
    current_notes: list[dict[str, Any]] = []
    for closure, media_ids, size in closures:
        if current_notes and current_size + size > part_size - margin:
            plans.append(
                PartPlan(
                    notes=tuple(current_notes),
                    media_ids=frozenset(current_media),
                    estimated_size=current_size,
                    note_count=len(current_notes),
                )
            )
            current = []
            current_media = set()
            current_size = shared_size
            current_notes = []
        current.append(closure)
        current_notes.append(closure["notes"][0])
        current_media.update(media_ids)
        current_size += size
    if current_notes:
        plans.append(
            PartPlan(
                notes=tuple(current_notes),
                media_ids=frozenset(current_media),
                estimated_size=current_size,
                note_count=len(current_notes),
            )
        )
    if len(plans) > MAX_SET_PARTS:
        raise SplitError(f"The source needs more than {MAX_SET_PARTS} parts.")
    return plans, ()


def _select_cross_rows(
    source: Source,
    plan: PartPlan,
) -> tuple[dict[str, list[dict[str, Any]]], list[str]]:
    notes = {str(note.get("note_id") or "") for note in plan.notes}
    card_ids = {
        str(row.get("fsrs_card_id") or "")
        for row in source.sections.get("card_definitions", [])
        if str(row.get("note_id") or "") in notes
    }
    chosen: dict[str, list[dict[str, Any]]] = {}
    warnings: list[str] = []
    groups = []
    for row in source.sections.get("groups", []):
        members = {str(item) for item in row.get("member_card_ids") or []}
        if members and members <= card_ids:
            groups.append(row)
    if groups:
        chosen["groups"] = groups
    items_by_session: dict[str, list[dict[str, Any]]] = {}
    for row in source.sections.get("review_session_items", []):
        items_by_session.setdefault(str(row.get("session_id") or ""), []).append(row)
    sessions = []
    kept_sessions: set[str] = set()
    for row in source.sections.get("review_sessions", []):
        session_id = str(row.get("session_id") or "")
        items = items_by_session.get(session_id, [])
        if items and all(str(item.get("card_id") or "") in card_ids for item in items):
            sessions.append(row)
            kept_sessions.add(session_id)
    if sessions:
        chosen["review_sessions"] = sessions
        chosen["review_session_items"] = [
            item for session_id in kept_sessions for item in items_by_session.get(session_id, [])
        ]
    version_plan = {
        str(row.get("version_id") or ""): str(row.get("plan_id") or "")
        for row in source.sections.get("revision_plan_versions", [])
    }
    planned_by_version: dict[str, list[dict[str, Any]]] = {}
    for row in source.sections.get("revision_planned_reviews", []):
        planned_by_version.setdefault(str(row.get("version_id") or ""), []).append(row)
    plan_cards: dict[str, set[str]] = {}
    for version_id, plan_id in version_plan.items():
        plan_cards.setdefault(plan_id, set()).update(
            str(row.get("card_id") or "") for row in planned_by_version.get(version_id, [])
        )
    kept_plans = {plan_id for plan_id, cards in plan_cards.items() if cards and cards <= card_ids}
    kept_versions = {
        version_id for version_id, plan_id in version_plan.items() if plan_id in kept_plans
    }
    for name in (
        "revision_plans",
        "revision_plan_versions",
        "revision_plan_days",
        "revision_planned_reviews",
        "revision_plan_adjustments",
    ):
        rows = source.sections.get(name, [])
        if name == "revision_plans":
            selected = [row for row in rows if str(row.get("plan_id") or "") in kept_plans]
        else:
            selected = [row for row in rows if str(row.get("version_id") or "") in kept_versions]
        if selected:
            chosen[name] = selected
    batches = []
    items_by_batch: dict[str, list[dict[str, Any]]] = {}
    for row in source.sections.get("assistant_proposal_items", []):
        items_by_batch.setdefault(str(row.get("batch_id") or ""), []).append(row)
    for row in source.sections.get("assistant_proposal_batches", []):
        batch_id = str(row.get("batch_id") or "")
        items = items_by_batch.get(batch_id, [])
        if not items:
            continue
        notes_t = {str(item.get("target_note_id")) for item in items if item.get("target_note_id")}
        if notes_t <= notes:
            batches.append(row)
    if batches:
        kept_batches = {str(row.get("batch_id") or "") for row in batches}
        chosen["assistant_proposal_batches"] = batches
        chosen["assistant_proposal_items"] = [
            item
            for item in source.sections.get("assistant_proposal_items", [])
            if str(item.get("batch_id") or "") in kept_batches
        ]
        chosen["assistant_proposal_events"] = [
            event
            for event in source.sections.get("assistant_proposal_events", [])
            if str(event.get("batch_id") or "") in kept_batches
        ]
    for name in ("groups", "review_sessions", "revision_plans", "assistant_proposal_batches"):
        total = len(source.sections.get(name, []))
        kept = len(chosen.get(name, []))
        if total > kept:
            warnings.append(f"Some {name} rows span parts and were omitted from this part.")
    return chosen, warnings


def _part_sections(
    source: Source,
    plan: PartPlan,
) -> dict[str, list[dict[str, Any]]]:
    sections: dict[str, list[dict[str, Any]]] = {
        name: list(source.sections.get(name, [])) for name in SHARED_SECTIONS
    }
    note_ids = {str(note.get("note_id") or "") for note in plan.notes}
    sections["notes"] = list(plan.notes)
    sections["note_options"] = [
        row
        for row in source.sections.get("note_options", [])
        if str(row.get("note_id") or "") in note_ids
    ]
    sections["card_definitions"] = [
        row
        for row in source.sections.get("card_definitions", [])
        if str(row.get("note_id") or "") in note_ids
    ]
    card_ids = {str(row.get("fsrs_card_id") or "") for row in sections["card_definitions"]}
    for name in CARD_SECTIONS:
        sections[name] = [
            row
            for row in source.sections.get(name, [])
            if str(row.get("card_id") or "") in card_ids
        ]
    presentation_ids = {
        str(row.get("presentation_id") or "") for row in sections["card_presentations"]
    }
    sections["card_presentation_options"] = [
        row
        for row in source.sections.get("card_presentation_options", [])
        if str(row.get("presentation_id") or "") in presentation_ids
    ]
    cross, _warnings = _select_cross_rows(source, plan)
    sections.update(cross)
    return {name: rows for name, rows in sections.items() if rows or name in SHARED_SECTIONS}


def _section_bytes(
    rows: Sequence[dict[str, Any]],
) -> list[tuple[bytes, int]]:
    chunks: list[tuple[bytes, int]] = []
    for start in range(0, max(len(rows), 1), CHUNK_RECORDS):
        chunk = rows[start : start + CHUNK_RECORDS]
        chunks.append(
            (
                json.dumps(
                    chunk,
                    ensure_ascii=False,
                    separators=(",", ":"),
                    sort_keys=True,
                ).encode("utf-8"),
                len(chunk),
            )
        )
    return chunks


def write_part(
    source: Source,
    plan: PartPlan,
    output: Path,
    *,
    index: int,
    set_block: dict[str, Any] | None = None,
) -> PartResult:
    sections = _part_sections(source, plan)
    media_ids = {
        media_id
        for row in sections.get("notes", [])
        for media_id in _media_refs(row.get("fields") or {})
    }
    for row in sections.get("note_options", []):
        media_ids.update(_media_refs(row.get("text") or ""))
    for row in sections.get("card_presentation_options", []):
        media_ids.update(_media_refs(row.get("text") or ""))
    media = [source.media[media_id] for media_id in sorted(media_ids) if media_id in source.media]
    name = f"{source.base}.part{index:02d}.fszd"
    path = output / name
    section_meta: list[dict[str, Any]] = []
    counts: dict[str, int] = {}
    temp = path.with_suffix(path.suffix + ".tmp")
    with (
        zipfile.ZipFile(source.path) as source_zip,
        zipfile.ZipFile(
            temp,
            "w",
            compression=zipfile.ZIP_DEFLATED,
            allowZip64=True,
        ) as archive,
    ):
        for section_name, rows in sorted(sections.items()):
            chunks = _section_bytes(rows)
            parts = len(chunks)
            for part, (data, records) in enumerate(chunks, start=1):
                if len(data) > MAX_SECTION_BYTES:
                    raise SplitError(f"Section {section_name!r} is too large.")
                rel = (
                    f"sections/{section_name}.json"
                    if parts == 1
                    else f"sections/{section_name}-{part:04d}.json"
                )
                info = zipfile.ZipInfo(rel, FIXED_DATE_TIME)
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, data)
                section_meta.append(
                    {
                        "name": section_name,
                        "part": part,
                        "parts": parts,
                        "path": rel,
                        "records": records,
                        "bytes": len(data),
                        "sha256": _sha256_bytes(data),
                    }
                )
            counts[section_name] = len(rows)
        media_files = []
        media_bytes = 0
        for item in media:
            if not item.path:
                continue
            data = source_zip.read(source.root_prefix + item.path)
            if len(data) != item.byte_size or _sha256_bytes(data) != item.sha256:
                raise SplitError(f"Media {item.path!r} changed while splitting.")
            info = zipfile.ZipInfo(item.path, FIXED_DATE_TIME)
            info.compress_type = zipfile.ZIP_STORED
            archive.writestr(info, data)
            media_files.append({**item.entry, "path": item.path})
            media_bytes += item.byte_size
        manifest = dict(source.manifest)
        manifest.update(
            {
                "exported_at": source.manifest.get("exported_at"),
                "counts": counts,
                "sections": section_meta,
                "media_files": media_files,
                "media": {
                    **(
                        source.manifest.get("media")
                        if isinstance(source.manifest.get("media"), dict)
                        else {}
                    ),
                    "referenced_count": len(media),
                    "included_count": len(media_files),
                    "bytes": media_bytes,
                },
            }
        )
        if set_block is not None:
            manifest["set"] = set_block
        archive.writestr(
            "manifest.json",
            json.dumps(
                manifest,
                ensure_ascii=False,
                indent=2,
                sort_keys=True,
            ).encode("utf-8"),
            compress_type=zipfile.ZIP_DEFLATED,
        )
    os.replace(temp, path)
    notes = len(sections.get("notes", []))
    cards = len(sections.get("cards", []))
    logs = len(sections.get("review_logs", []))
    return PartResult(
        name=name,
        path=path,
        size=path.stat().st_size,
        sha256=_sha256_file(path),
        notes=notes,
        cards=cards,
        review_logs=logs,
        media_count=len(media),
        media_bytes=media_byte_count(media),
    )


def media_byte_count(media: Sequence[SourceMedia]) -> int:
    return sum(item.byte_size for item in media if item.path)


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
                "notes": entry.notes,
                "cards": entry.cards,
                "media_count": entry.media_count,
                "media_bytes": entry.media_bytes,
            }
            for entry in parts
        ]
    return block


def _set_id(source: Source, part_size: int) -> str:
    signature = "|".join(
        str(row.get("guid") or row.get("note_id"))
        for row in source.sections.get("notes", [])
    )
    return str(
        uuid.uuid5(
            uuid.NAMESPACE_URL,
            f"{source.base}:{part_size}:{signature}",
        )
    )


def verify_part(path: Path) -> None:
    try:
        with zipfile.ZipFile(path) as archive:
            bad = archive.testzip()
            if bad is not None:
                raise VerificationError(f"{path.name} failed its CRC check.")
            manifest = json.loads(archive.read("manifest.json"))
            if manifest.get("format") != FSZD_FORMAT:
                raise VerificationError(f"{path.name} has the wrong format.")
            for meta in manifest.get("sections", []):
                data = archive.read(meta["path"])
                if len(data) != meta["bytes"] or _sha256_bytes(data) != meta["sha256"]:
                    raise VerificationError(f"{path.name} section {meta['name']!r} failed.")
            for item in manifest.get("media_files", []):
                if item.get("path"):
                    data = archive.read(item["path"])
                    if len(data) != item["bytes"] or _sha256_bytes(data) != item["sha256"]:
                        raise VerificationError(f"{path.name} media {item['path']!r} failed.")
    except VerificationError:
        raise
    except (OSError, zipfile.BadZipFile, KeyError, json.JSONDecodeError) as exc:
        raise VerificationError(f"{path.name} could not be verified: {exc}") from exc


def split(
    source_path: Path,
    *,
    part_size: int = DEFAULT_PART_SIZE,
    output_dir: Path | None = None,
    force: bool = False,
    dry_run: bool = False,
    verify: bool = True,
) -> SplitResult:
    if part_size < MIN_PART_SIZE:
        raise UsageError(f"--part-size must be at least {MIN_PART_SIZE} bytes.")
    source = parse_source(source_path)
    plans, _unused = plan_parts(source, part_size)
    warnings: list[str] = list(source.warnings)
    for plan in plans:
        _rows, plan_warnings = _select_cross_rows(source, plan)
        for warning in plan_warnings:
            if warning not in warnings:
                warnings.append(warning)
    destination = output_dir or source_path.parent / f"{source.base}.fszd-set"
    part_count = len(plans)
    if dry_run:
        return SplitResult(
            source=source.path,
            output=destination,
            manifest=None,
            parts=tuple(
                PartResult(
                    name=f"{source.base}.part{index:02d}.fszd",
                    path=destination / f"{source.base}.part{index:02d}.fszd",
                    size=plan.estimated_size,
                    sha256="",
                    notes=plan.note_count,
                    cards=0,
                    review_logs=0,
                    media_count=len(plan.media_ids),
                    media_bytes=0,
                )
                for index, plan in enumerate(plans, start=1)
            ),
            warnings=tuple(warnings),
        )
    if destination.exists() and not force:
        raise OutputExistsError(f"{destination} already exists; use --force.")
    if source_path.resolve().is_relative_to(destination.resolve()):
        raise UsageError("The output directory must not contain the source archive.")
    if destination.exists():
        shutil.rmtree(destination)
    destination.mkdir(parents=True)
    results: dict[int, PartResult] = {}
    set_id = _set_id(source, part_size)
    try:
        # Siblings 2..N first; part01 carries the table and is written last.
        for index in range(2, part_count + 1):
            block = _set_block(
                set_id, source, part=index, part_count=part_count
            )
            part = write_part(
                source,
                plans[index - 1],
                destination,
                index=index,
                set_block=block,
            )
            if part.size > part_size:
                raise SplitError(
                    f"{part.name} is {part.size} bytes, above the requested "
                    f"{part_size}-byte part size; increase --part-size."
                )
            if verify:
                verify_part(part.path)
            results[index] = part
        results[1] = PartResult(
            name=f"{source.base}.part01.fszd",
            path=destination / f"{source.base}.part01.fszd",
            size=0,
            sha256="0" * 64,
            notes=plans[0].note_count,
            cards=0,
            review_logs=0,
            media_count=len(plans[0].media_ids),
            media_bytes=0,
        )
        table = [results[index] for index in range(1, part_count + 1)]
        first_block = _set_block(
            set_id,
            source,
            part=1,
            part_count=part_count,
            parts=table,
        )
        first = write_part(
            source,
            plans[0],
            destination,
            index=1,
            set_block=first_block,
        )
        if verify:
            verify_part(first.path)
        results[1] = first
    except BaseException:
        shutil.rmtree(destination, ignore_errors=True)
        raise
    return SplitResult(
        source=source.path,
        output=destination,
        manifest=None,
        parts=tuple(results[index] for index in range(1, part_count + 1)),
        warnings=tuple(warnings),
    )


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Split a .fszd deck archive into independent parts."
    )
    parser.add_argument("source", type=Path)
    parser.add_argument("--part-size", type=int, default=DEFAULT_PART_SIZE)
    parser.add_argument("--output-dir", type=Path)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--no-verify", action="store_true")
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
    if args.json:
        print(json.dumps(result.as_dict(), ensure_ascii=False, indent=2))
    else:
        print(f"Wrote {len(result.parts)} part(s) to {result.output}")
        for warning in result.warnings:
            print(f"warning: {warning}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
