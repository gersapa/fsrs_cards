"""Derived browser-search projections.

One implementation feeds the write paths, the migration backfill, and the
repair rebuild, so the read model cannot drift between them. Everything here is
pure: no database or service dependencies.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

# A control character that cannot arise from ordinary note editing. Matching
# doubles it inside values, so a needle can never span two field boundaries.
DELIMITER = "\x1f"


@dataclass(frozen=True, slots=True)
class FieldSpec:
    name: str
    ordinal: int
    exclude_from_search: bool = False


@dataclass(frozen=True, slots=True)
class SearchFieldProjection:
    ordinal: int
    field_name: str
    field_name_fold: str
    field_text: str
    field_fold: str
    searchable: bool


@dataclass(frozen=True, slots=True)
class NoteSearchProjection:
    search_text_raw: str
    search_text_fold: str
    has_searchable_fields: bool
    sort_text: str
    answer_text: str
    fields: tuple[SearchFieldProjection, ...]


class _DeckLike(Protocol):
    @property
    def id(self) -> UUID: ...

    @property
    def parent_id(self) -> UUID | None: ...

    @property
    def name(self) -> str: ...


def _escape_delimiter(value: str) -> str:
    return value.replace(DELIMITER, DELIMITER * 2)


def project_note(
    fields: Mapping[str, str],
    specs: Sequence[FieldSpec],
    sort_field_ordinal: int,
) -> NoteSearchProjection:
    ordered = sorted(specs, key=lambda spec: spec.ordinal)
    rows: list[SearchFieldProjection] = []
    searchable_raw: list[str] = []
    searchable_fold: list[str] = []
    for spec in ordered:
        value = fields.get(spec.name, "")
        if value == "":
            continue
        fold = value.casefold()
        searchable = not spec.exclude_from_search
        rows.append(
            SearchFieldProjection(
                ordinal=spec.ordinal,
                field_name=spec.name,
                field_name_fold=spec.name.casefold(),
                field_text=value,
                field_fold=fold,
                searchable=searchable,
            )
        )
        if searchable:
            searchable_raw.append(_escape_delimiter(value))
            searchable_fold.append(_escape_delimiter(fold))
    sort_name = next(
        (spec.name for spec in ordered if spec.ordinal == sort_field_ordinal),
        ordered[0].name if ordered else "",
    )
    answer_name = next(
        (spec.name for spec in ordered if spec.name != sort_name),
        "",
    )
    # Image Occlusion's structural fields are not human-readable browser
    # columns; use the header and Back Extra instead.
    field_names = {spec.name for spec in ordered}
    if "occlusion" in field_names:
        if "header" in field_names:
            sort_name = "header"
        if "back_extra" in field_names:
            answer_name = "back_extra"
    search_raw = (
        f"{DELIMITER}{DELIMITER.join(searchable_raw)}{DELIMITER}"
        if searchable_raw
        else ""
    )
    search_fold = (
        f"{DELIMITER}{DELIMITER.join(searchable_fold)}{DELIMITER}"
        if searchable_fold
        else ""
    )
    return NoteSearchProjection(
        search_text_raw=search_raw,
        search_text_fold=search_fold,
        has_searchable_fields=any(
            not spec.exclude_from_search for spec in ordered
        ),
        sort_text=fields.get(sort_name, "").casefold(),
        answer_text=fields.get(answer_name, "").casefold(),
        fields=tuple(rows),
    )


def project_tags(names: Sequence[str]) -> str:
    """The exact text used by the browser's ``tags`` sort column."""
    return ", ".join(sorted(names))


def deck_paths(decks: Sequence[_DeckLike]) -> dict[UUID, str]:
    """Resolve every deck's full ``Parent::Child`` path."""
    by_id = {deck.id: deck for deck in decks}
    memo: dict[UUID, str] = {}

    def resolve(deck_id: UUID, seen: frozenset[UUID] = frozenset()) -> str:
        cached = memo.get(deck_id)
        if cached is not None:
            return cached
        deck = by_id.get(deck_id)
        if deck is None:
            return ""
        if deck.id in seen:
            path = deck.name
        elif deck.parent_id is not None and deck.parent_id in by_id:
            parent = resolve(deck.parent_id, seen | {deck.id})
            path = f"{parent}::{deck.name}" if parent else deck.name
        else:
            path = deck.name
        memo[deck_id] = path
        return path

    return {deck.id: resolve(deck.id) for deck in decks}
