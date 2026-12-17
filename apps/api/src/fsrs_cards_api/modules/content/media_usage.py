"""Media usage counts and references exposed to the media module.

The media module owns the companion store; this service owns the only read of
main-library note fields, so the boundary stays at an application interface.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.shared.media_references import (
    MediaContextNote,
    MediaUsageReference,
    MediaUsageReferencePage,
    media_ids_in_fields,
    media_ids_in_text,
    media_mentions_in_fields,
)

from .ports import ContentUnitOfWorkFactory

TITLE_MAX_LENGTH = 120
UNTITLED_NOTE = "Untitled note"


def _truncate(collapsed: str, max_length: int) -> str:
    if len(collapsed) <= max_length:
        return collapsed
    return f"{collapsed[: max_length - 1].rstrip()}…"


def note_title(
    sort_text: str,
    answer_text: str,
    *,
    max_length: int = TITLE_MAX_LENGTH,
) -> str:
    for candidate in (sort_text, answer_text):
        collapsed = " ".join(candidate.split())
        if collapsed:
            return _truncate(collapsed, max_length)
    return UNTITLED_NOTE


def note_title_from_fields(
    fields: object,
    sort_text: str,
    answer_text: str,
    *,
    max_length: int = TITLE_MAX_LENGTH,
) -> str:
    if isinstance(fields, Mapping):
        values = fields.get("values")
        if not isinstance(values, Mapping):
            values = fields
        for value in values.values():
            if isinstance(value, str):
                collapsed = " ".join(value.split())
                if collapsed:
                    return _truncate(collapsed, max_length)
    return note_title(sort_text, answer_text, max_length=max_length)


class ContentMediaUsageService:
    def __init__(self, uow_factory: ContentUnitOfWorkFactory) -> None:
        self._uow = uow_factory

    def counts(self, user_id: UserId) -> Mapping[UUID, int]:
        with self._uow() as uow:
            rows = uow.notes.list_live_fields(user_id)
            option_texts = uow.options.list_texts(user_id)
        return self._count_fields(rows, option_texts)

    def protected_counts(self, user_id: UserId) -> Mapping[UUID, int]:
        """Usage that must block permanent deletion, including the bin."""
        with self._uow() as uow:
            rows = uow.notes.list_all_fields(user_id)
            option_texts = uow.options.list_texts(
                user_id, include_deleted_notes=True
            )
        return self._count_fields(rows, option_texts)

    @staticmethod
    def _count_fields(
        rows: Sequence[object],
        option_texts: Sequence[tuple[UUID, str]] = (),
    ) -> Mapping[UUID, int]:
        counts: dict[UUID, int] = {}
        for fields in rows:
            for media_id in media_ids_in_fields(fields):
                counts[media_id] = counts.get(media_id, 0) + 1
        # Multiple-choice option text can carry a media reference too; the
        # media store must not delete an image the options still render.
        for _note_id, text in option_texts:
            for media_id in media_ids_in_text(text):
                counts[media_id] = counts.get(media_id, 0) + 1
        return counts

    def count(self, user_id: UserId, media_id: UUID) -> int:
        return self.counts(user_id).get(media_id, 0)

    def references(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        limit: int,
    ) -> MediaUsageReferencePage:
        with self._uow() as uow:
            rows = uow.notes.list_live_reference_rows(user_id)
            option_note_ids = {
                note_id
                for note_id, text in uow.options.list_texts(user_id)
                if media_id in media_ids_in_text(text)
            }
        references = [
            MediaUsageReference(
                note_id=row.note_id,
                title=note_title_from_fields(
                    row.fields,
                    row.sort_text,
                    row.answer_text,
                ),
                deck_id=row.deck_id,
                deck_path=row.deck_path,
                updated_at=row.updated_at,
            )
            for row in rows
            if media_id in media_ids_in_fields(row.fields)
            or row.note_id in option_note_ids
        ]
        references.sort(key=lambda reference: str(reference.note_id))
        references.sort(key=lambda reference: reference.updated_at, reverse=True)
        total = len(references)
        if limit <= 0:
            items: tuple[MediaUsageReference, ...] = ()
        else:
            items = tuple(references[:limit])
        return MediaUsageReferencePage(items=items, total=total)

    def tag_context(
        self,
        user_id: UserId,
        media_id: UUID,
        *,
        note_limit: int = 5,
        nearby_chars: int = 160,
    ) -> tuple[MediaContextNote, ...]:
        if note_limit <= 0:
            return ()
        with self._uow() as uow:
            rows = uow.notes.list_live_reference_rows(user_id)
            option_texts = uow.options.list_texts(user_id)
            options_by_note: dict[UUID, list[str]] = {}
            for note_id, text in option_texts:
                if media_id in media_ids_in_text(text):
                    options_by_note.setdefault(note_id, []).append(text)
            matched = [
                row
                for row in rows
                if media_id in media_ids_in_fields(row.fields)
                or row.note_id in options_by_note
            ]
            matched.sort(key=lambda row: str(row.note_id))
            matched.sort(key=lambda row: row.updated_at, reverse=True)
            selected = matched[:note_limit]
            tag_map = uow.tags.list_for_notes(
                user_id,
                [row.note_id for row in selected],
            )
        return tuple(
            MediaContextNote(
                note_id=row.note_id,
                tags=tag_map.get(row.note_id, ()),
                media_ids=frozenset(
                    media_ids_in_fields(row.fields)
                    | {
                        found
                        for text in options_by_note.get(row.note_id, ())
                        for found in media_ids_in_text(text)
                    }
                ),
                mentions=(
                    media_mentions_in_fields(
                        row.fields,
                        media_id,
                        nearby_chars=nearby_chars,
                    )
                    + media_mentions_in_fields(
                        {"values": options_by_note.get(row.note_id, [])},
                        media_id,
                        nearby_chars=nearby_chars,
                    )
                ),
            )
            for row in selected
        )
