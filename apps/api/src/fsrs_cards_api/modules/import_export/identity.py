"""Note identity for imports.

A supplied GUID is authoritative: it either matches an active note of the same
note type or the row creates a new note. Files without GUIDs fall back to the
note type's first field, normalized so spreadsheet edits do not produce
accidental duplicates.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from uuid import UUID

from fsrs_cards_api.modules.content.models import (
    NoteGuidEntry,
    NoteImportCandidate,
)


def normalize_first_field(value: str) -> str:
    normalized = unicodedata.normalize("NFC", value)
    normalized = re.sub(r"\s+", " ", normalized.strip())
    return normalized.casefold()


@dataclass(frozen=True, slots=True)
class MatchResult:
    candidate: NoteImportCandidate | None = None
    fresh_guid: bool = False
    warning: str | None = None
    error_code: str | None = None
    error_message: str | None = None
    skip: bool = False


class ImportCandidateIndex:
    """GUID and first-field indexes built once per import file."""

    def __init__(
        self,
        candidates: Iterable[NoteImportCandidate],
        guid_entries: Iterable[NoteGuidEntry],
        *,
        note_type_key: str,
        first_field: str,
        deck_ids: frozenset[UUID] | None,
    ) -> None:
        self._note_type_key = note_type_key
        self._first_field = first_field
        self._deck_ids = deck_ids
        self._by_guid: dict[str, NoteImportCandidate] = {}
        self._by_first: dict[str, list[NoteImportCandidate]] = {}
        for candidate in candidates:
            self._by_guid[candidate.guid] = candidate
            if self._deck_ids is not None and candidate.deck_id not in self._deck_ids:
                continue
            key = normalize_first_field(candidate.fields.get(first_field, ""))
            if key:
                self._by_first.setdefault(key, []).append(candidate)
        for matches in self._by_first.values():
            matches.sort(key=lambda item: (item.created_at, str(item.note_id)))
        self._guid_entries = {
            entry.guid: entry for entry in guid_entries
        }

    def add(self, candidate: NoteImportCandidate) -> None:
        """Keep the index current after a row creates a note."""
        self._by_guid[candidate.guid] = candidate
        if self._deck_ids is not None and candidate.deck_id not in self._deck_ids:
            return
        key = normalize_first_field(candidate.fields.get(self._first_field, ""))
        if not key:
            return
        matches = self._by_first.setdefault(key, [])
        matches.append(candidate)
        matches.sort(key=lambda item: (item.created_at, str(item.note_id)))

    def replace(self, candidate: NoteImportCandidate) -> None:
        """Refresh a candidate after an update in the same file."""
        previous = self._by_guid.get(candidate.guid)
        if previous is not None:
            key = normalize_first_field(
                previous.fields.get(self._first_field, "")
            )
            matches = self._by_first.get(key)
            if matches is not None:
                self._by_first[key] = [
                    item for item in matches if item.note_id != candidate.note_id
                ]
        self.add(candidate)

    def match(
        self,
        *,
        guid: str | None,
        first_value: str,
        duplicate: bool,
    ) -> MatchResult:
        if duplicate:
            # Duplicate mode always creates a fresh identity, but a supplied
            # GUID that already exists must not be reused: skip the row.
            if guid and (guid in self._by_guid or guid in self._guid_entries):
                return MatchResult(skip=True)
            return MatchResult()

        if guid:
            candidate = self._by_guid.get(guid)
            if candidate is not None:
                return MatchResult(candidate=candidate)
            entry = self._guid_entries.get(guid)
            if entry is not None:
                if entry.note_type_key != self._note_type_key:
                    return MatchResult(
                        error_code="guid_conflict",
                        error_message=(
                            "the GUID belongs to a note of another type "
                            f"({entry.note_type_key})"
                        ),
                    )
                if entry.deleted_at is not None:
                    return MatchResult(
                        fresh_guid=True,
                        warning=(
                            "the GUID belongs to a deleted note; a new GUID "
                            "will be assigned"
                        ),
                    )
            # A supplied GUID that is not in the library identifies a new note.
            return MatchResult()

        key = normalize_first_field(first_value)
        if not key:
            return MatchResult(
                error_code="empty_identity",
                error_message="the first field is required",
            )
        matches = self._by_first.get(key, ())
        if not matches:
            return MatchResult()
        if len(matches) > 1:
            return MatchResult(
                candidate=matches[0],
                warning=(
                    "several notes share this first field; the oldest will "
                    "be updated"
                ),
            )
        return MatchResult(candidate=matches[0])
