"""Pure duplicate-note scan helpers.

The Browser's Find Duplicates action groups the active notes of one note type
by the normalized value of a chosen field. These functions do no I/O; the
content service reads the candidates and passes them in.

Normalization matches the import identity rule for GUID-less files (NFC,
whitespace collapsed, casefold) so a scan finds the same accidental duplicates
the importer would have matched. HTML is compared as stored: v1 does not strip
markup or fold accents.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, replace
from datetime import date, datetime
from uuid import UUID

from .models import NoteStudySummary

# Bound the strings carried to the UI; a field may hold a full article.
MAX_SUMMARY_CHARS = 500
# How many recent ratings the dialog shows per duplicate.
RECENT_GRADE_LIMIT = 6

_WHITESPACE = re.compile(r"\s+")


def normalize_duplicate_value(value: str) -> str:
    """NFC, collapse whitespace, trim, casefold."""
    normalized = unicodedata.normalize("NFC", value)
    return _WHITESPACE.sub(" ", normalized.strip()).casefold()


def summarize(value: str) -> str:
    """Trim a field value for transport, marking a cut with an ellipsis."""
    trimmed = value.strip()
    if len(trimmed) <= MAX_SUMMARY_CHARS:
        return trimmed
    return trimmed[: MAX_SUMMARY_CHARS - 1].rstrip() + "…"


@dataclass(frozen=True, slots=True)
class DuplicateCandidate:
    """One active note of the scanned type, with the data the scan needs."""

    note_id: UUID
    guid: str
    deck_id: UUID
    fields: Mapping[str, str]
    created_at: datetime
    card_count: int
    tags: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class DuplicateNote:
    note_id: UUID
    guid: str
    deck_id: UUID
    # The chosen field's value as stored, shortened for display.
    value: str
    # The type's first field, shortened, so a group row has a readable label.
    preview: str
    card_count: int
    created_at: datetime
    tags: tuple[str, ...]
    # Populated by ``attach_study_summaries`` after grouping.
    reps: int = 0
    recent_grades: tuple[int, ...] = ()
    last_grade: int | None = None
    last_grade_day: date | None = None


@dataclass(frozen=True, slots=True)
class DuplicateGroup:
    # Normalized value the notes share.
    value: str
    # The keeper's raw value, for display.
    display_value: str
    # Total notes in the group, before the member cap.
    note_count: int
    # Oldest first; the first note is the default keeper.
    notes: tuple[DuplicateNote, ...]


@dataclass(frozen=True, slots=True)
class DuplicateScan:
    scanned: int
    group_count: int
    duplicate_note_count: int
    truncated: bool
    groups: tuple[DuplicateGroup, ...]


def find_duplicate_groups(
    candidates: Iterable[DuplicateCandidate],
    *,
    field: str,
    preview_field: str,
    max_groups: int,
    max_members: int,
) -> DuplicateScan:
    """Group candidates by one field and return the groups worth showing.

    Empty (or whitespace-only) values are skipped: they are missing data, not
    duplicates. A group needs at least two notes. Notes are ordered oldest
    first, matching the importer's "oldest wins" rule, so the default keeper is
    the first member and always survives the member cap.
    """
    scanned = 0
    buckets: dict[str, list[DuplicateCandidate]] = {}
    for candidate in candidates:
        scanned += 1
        key = normalize_duplicate_value(candidate.fields.get(field, ""))
        if not key:
            continue
        buckets.setdefault(key, []).append(candidate)

    duplicate_groups = [
        (key, members) for key, members in buckets.items() if len(members) > 1
    ]
    duplicate_groups.sort(
        key=lambda item: (
            -len(item[1]),
            item[0],
        )
    )

    groups: list[DuplicateGroup] = []
    truncated = len(duplicate_groups) > max_groups
    for key, members in duplicate_groups[:max_groups]:
        members.sort(key=lambda item: (item.created_at, str(item.note_id)))
        if len(members) > max_members:
            truncated = True
        shown = members[:max_members]
        first = shown[0]
        groups.append(
            DuplicateGroup(
                value=key,
                display_value=summarize(first.fields.get(field, "")),
                note_count=len(members),
                notes=tuple(
                    DuplicateNote(
                        note_id=member.note_id,
                        guid=member.guid,
                        deck_id=member.deck_id,
                        value=summarize(member.fields.get(field, "")),
                        preview=summarize(member.fields.get(preview_field, "")),
                        card_count=member.card_count,
                        created_at=member.created_at,
                        tags=member.tags,
                    )
                    for member in shown
                ),
            )
        )

    return DuplicateScan(
        scanned=scanned,
        group_count=len(duplicate_groups),
        duplicate_note_count=sum(
            len(members) - 1 for _key, members in duplicate_groups
        ),
        truncated=truncated,
        groups=tuple(groups),
    )


def attach_study_summaries(
    scan: DuplicateScan,
    summaries: Mapping[UUID, NoteStudySummary],
) -> DuplicateScan:
    """Copy review totals and recent grades onto each returned note."""

    def enrich(note: DuplicateNote) -> DuplicateNote:
        summary = summaries.get(note.note_id)
        if summary is None:
            return note
        return replace(
            note,
            reps=summary.reps,
            recent_grades=summary.recent_grades,
            last_grade=summary.last_grade,
            last_grade_day=summary.last_grade_day,
        )

    return replace(
        scan,
        groups=tuple(
            replace(
                group,
                notes=tuple(enrich(note) for note in group.notes),
            )
            for group in scan.groups
        ),
    )
