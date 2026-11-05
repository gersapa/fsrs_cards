"""Maintained one-row-per-actionable-card projection for the browser.

The table is derived and rebuildable. Writes that can change a browser row call
into this module inside the same transaction, so search reads a single indexed
table instead of joining cards, definitions, notes, and templates per request.
"""

from __future__ import annotations

from collections.abc import Collection, Mapping, Sequence
from typing import Any
from uuid import UUID

from sqlalchemy import and_, delete, func, insert, select
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards
from fsrs_cards_api.modules.content.search_projection import (
    FieldSpec,
    project_tags,
)

from .mappers import fields_values
from .models import (
    browser_cards,
    card_burials,
    card_definitions,
    card_flags,
    card_priorities,
    card_suspensions,
    card_templates,
    note_tags,
    note_type_fields,
    note_types,
    notes,
    tags,
)

PRIORITY_DEFAULT = 3
_CHUNK = 500


class SqlBrowserIndexRepository:
    def __init__(self, session: Session) -> None:
        self._session = session
        self._specs: dict[UUID, tuple[tuple[FieldSpec, ...], int]] = {}

    # -- derivation -------------------------------------------------------

    def _specs_for(self, note_type_id: UUID) -> tuple[tuple[FieldSpec, ...], int]:
        cached = self._specs.get(note_type_id)
        if cached is not None:
            return cached
        sort_ordinal = self._session.execute(
            select(note_types.c.sort_field_ordinal).where(
                note_types.c.note_type_id == note_type_id
            )
        ).scalar_one_or_none()
        specs = tuple(
            FieldSpec(
                name=str(row.name),
                ordinal=int(row.ordinal),
                exclude_from_search=bool(row.exclude_from_search),
            )
            for row in self._session.execute(
                select(
                    note_type_fields.c.ordinal,
                    note_type_fields.c.name,
                    note_type_fields.c.exclude_from_search,
                )
                .where(note_type_fields.c.note_type_id == note_type_id)
                .order_by(note_type_fields.c.ordinal)
            )
        )
        cached = (specs, int(sort_ordinal) if sort_ordinal is not None else 0)
        self._specs[note_type_id] = cached
        return cached

    def _tags(self, user_id: UUID, note_ids: Sequence[UUID]) -> dict[UUID, list[str]]:
        if not note_ids:
            return {}
        result: dict[UUID, list[str]] = {}
        rows = self._session.execute(
            select(note_tags.c.note_id, tags.c.name)
            .select_from(
                note_tags.join(
                    tags,
                    and_(
                        tags.c.user_id == note_tags.c.user_id,
                        tags.c.tag_id == note_tags.c.tag_id,
                    ),
                )
            )
            .where(
                note_tags.c.user_id == user_id,
                note_tags.c.note_id.in_(list(note_ids)),
            )
            .order_by(note_tags.c.note_id, tags.c.name)
        ).all()
        for note_id, name in rows:
            result.setdefault(note_id, []).append(str(name))
        return result

    def _notes(
        self,
        user_id: UUID,
        note_ids: Sequence[UUID],
    ) -> dict[UUID, Any]:
        if not note_ids:
            return {}
        rows = self._session.execute(
            select(
                notes.c.note_id,
                notes.c.note_type_id,
                notes.c.deck_id,
                notes.c.fields,
                notes.c.created_at,
                notes.c.updated_at,
                notes.c.search_text_raw,
                notes.c.search_text_fold,
                notes.c.has_searchable_fields,
                notes.c.sort_text,
                notes.c.answer_text,
                notes.c.tags_text,
            ).where(
                notes.c.user_id == user_id,
                notes.c.note_id.in_(list(note_ids)),
                notes.c.deleted_at.is_(None),
            )
        ).all()
        return {row.note_id: row for row in rows}

    def _card_rows(
        self,
        user_id: UUID,
        note_ids: Sequence[UUID],
    ) -> Sequence[Any]:
        if not note_ids:
            return ()
        return self._session.execute(
            select(
                cards.c.card_id,
                cards.c.state,
                cards.c.due,
                cards.c.reps,
                cards.c.lapses,
                cards.c.stability,
                cards.c.difficulty,
                cards.c.last_review,
                card_definitions.c.card_definition_id,
                card_definitions.c.note_id,
                card_definitions.c.ordinal.label("definition_ordinal"),
                card_templates.c.key.label("template_key"),
                card_templates.c.name.label("template_name"),
                func.coalesce(card_priorities.c.priority, PRIORITY_DEFAULT).label(
                    "priority"
                ),
                func.coalesce(card_flags.c.flag, 0).label("flag"),
                card_suspensions.c.card_id.label("suspended_card_id"),
                card_burials.c.until_day.label("burial_until"),
            )
            .select_from(
                cards.join(
                    card_definitions,
                    and_(
                        card_definitions.c.user_id == cards.c.user_id,
                        card_definitions.c.fsrs_card_id == cards.c.card_id,
                    ),
                )
                .join(
                    card_templates,
                    card_templates.c.template_id
                    == card_definitions.c.template_id,
                )
                .outerjoin(
                    card_priorities,
                    and_(
                        card_priorities.c.user_id == cards.c.user_id,
                        card_priorities.c.card_id == cards.c.card_id,
                    ),
                )
                .outerjoin(
                    card_flags,
                    and_(
                        card_flags.c.user_id == cards.c.user_id,
                        card_flags.c.card_id == cards.c.card_id,
                    ),
                )
                .outerjoin(
                    card_suspensions,
                    and_(
                        card_suspensions.c.user_id == cards.c.user_id,
                        card_suspensions.c.card_id == cards.c.card_id,
                    ),
                )
                .outerjoin(
                    card_burials,
                    and_(
                        card_burials.c.user_id == cards.c.user_id,
                        card_burials.c.card_id == cards.c.card_id,
                    ),
                )
            )
            .where(
                cards.c.user_id == user_id,
                card_definitions.c.note_id.in_(list(note_ids)),
                card_definitions.c.deleted_at.is_(None),
                card_templates.c.deleted_at.is_(None),
            )
        ).all()

    def _rows(
        self,
        user_id: UUID,
        note_ids: Sequence[UUID],
    ) -> list[dict[str, Any]]:
        note_rows = self._notes(user_id, note_ids)
        if not note_rows:
            return []
        tag_map = self._tags(user_id, list(note_rows))
        rows: list[dict[str, Any]] = []
        for card in self._card_rows(user_id, list(note_rows)):
            note = note_rows.get(card.note_id)
            if note is None:
                continue
            tag_names = tag_map.get(card.note_id, [])
            rows.append(
                {
                    "user_id": user_id,
                    "card_id": card.card_id,
                    "card_definition_id": card.card_definition_id,
                    "note_id": card.note_id,
                    "note_type_id": note.note_type_id,
                    "deck_id": note.deck_id,
                    "template_key": str(card.template_key),
                    "template_name": str(card.template_name),
                    "template_name_fold": str(card.template_name).casefold(),
                    "definition_ordinal": int(card.definition_ordinal),
                    "fields": fields_values(note.fields),
                    "tags": tag_names,
                    "search_text_raw": note.search_text_raw,
                    "search_text_fold": note.search_text_fold,
                    "has_searchable_fields": note.has_searchable_fields,
                    "sort_text": note.sort_text,
                    "answer_text": note.answer_text,
                    "tags_text": note.tags_text,
                    "sort_prefix": note.sort_text[:200],
                    "answer_prefix": note.answer_text[:200],
                    "tags_prefix": note.tags_text[:200],
                    "state": int(card.state),
                    "due": card.due,
                    "reps": int(card.reps),
                    "lapses": int(card.lapses),
                    "stability": card.stability,
                    "difficulty": card.difficulty,
                    "last_review": card.last_review,
                    "priority": int(card.priority),
                    "flag": int(card.flag),
                    "suspended": card.suspended_card_id is not None,
                    "burial_until": (
                        None
                        if card.burial_until is None
                        else str(card.burial_until)
                    ),
                    "created_at": note.created_at,
                    "updated_at": note.updated_at,
                }
            )
        return rows

    # -- maintenance ------------------------------------------------------

    def _replace(
        self,
        user_id: UUID,
        note_ids: Collection[UUID],
        rows: Sequence[Mapping[str, Any]],
    ) -> None:
        if note_ids:
            self._session.execute(
                delete(browser_cards).where(
                    browser_cards.c.user_id == user_id,
                    browser_cards.c.note_id.in_(list(note_ids)),
                )
            )
        if rows:
            self._session.execute(insert(browser_cards), list(rows))

    def sync_note(self, user_id: UUID, note_id: UUID) -> None:
        self._replace(user_id, (note_id,), self._rows(user_id, (note_id,)))

    def sync_card(self, user_id: UUID, card_id: UUID) -> None:
        note_id = self._session.execute(
            select(card_definitions.c.note_id).where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.fsrs_card_id == card_id,
                card_definitions.c.deleted_at.is_(None),
            )
        ).scalar_one_or_none()
        if note_id is None:
            self._session.execute(
                delete(browser_cards).where(
                    browser_cards.c.user_id == user_id,
                    browser_cards.c.card_id == card_id,
                )
            )
            return
        self.sync_note(user_id, note_id)

    def sync_tags(self, user_id: UUID, note_id: UUID) -> None:
        names = self._tags(user_id, (note_id,)).get(note_id, [])
        tags_text = project_tags(names)
        self._session.execute(
            browser_cards.update()
            .where(
                browser_cards.c.user_id == user_id,
                browser_cards.c.note_id == note_id,
            )
            .values(
                tags=names,
                tags_text=tags_text,
                tags_prefix=tags_text[:200],
            )
        )

    def delete_note(self, user_id: UUID, note_id: UUID) -> None:
        self._session.execute(
            delete(browser_cards).where(
                browser_cards.c.user_id == user_id,
                browser_cards.c.note_id == note_id,
            )
        )

    def rebuild_user(self, user_id: UUID) -> None:
        self._session.execute(
            delete(browser_cards).where(browser_cards.c.user_id == user_id)
        )
        last: UUID | None = None
        while True:
            query = select(notes.c.note_id).where(
                notes.c.user_id == user_id,
                notes.c.deleted_at.is_(None),
            )
            if last is not None:
                query = query.where(notes.c.note_id > last)
            note_ids = list(
                self._session.execute(
                    query.order_by(notes.c.note_id).limit(_CHUNK)
                ).scalars()
            )
            if not note_ids:
                return
            rows = self._rows(user_id, note_ids)
            if rows:
                self._session.execute(insert(browser_cards), rows)
            last = note_ids[-1]

    def rebuild_note_type(self, user_id: UUID, note_type_id: UUID) -> None:
        self._specs.pop(note_type_id, None)
        last: UUID | None = None
        while True:
            query = select(notes.c.note_id).where(
                notes.c.user_id == user_id,
                notes.c.note_type_id == note_type_id,
                notes.c.deleted_at.is_(None),
            )
            if last is not None:
                query = query.where(notes.c.note_id > last)
            note_ids = list(
                self._session.execute(
                    query.order_by(notes.c.note_id).limit(_CHUNK)
                ).scalars()
            )
            if not note_ids:
                return
            self._replace(user_id, note_ids, self._rows(user_id, note_ids))
            last = note_ids[-1]
