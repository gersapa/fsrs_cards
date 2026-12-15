"""Queries and the single permanent-purge path for the content Recycle Bin."""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime
from typing import Any
from uuid import UUID

from fsrs_core.kernel.ids import UserId
from sqlalchemy import delete, exists, func, literal, or_, select, union_all, update
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.mappers import (
    card_definition_from_row,
    fields_values,
)
from fsrs_cards_api.infrastructure.content.models import (
    browser_cards,
    card_burials,
    card_definitions,
    card_flags,
    card_importance,
    card_schedule_changes,
    card_skips,
    card_suspensions,
    card_templates,
    group_members,
    note_options,
    note_search_fields,
    note_tags,
    note_type_fields,
    note_type_prefs,
    note_types,
    notes,
)
from fsrs_cards_api.infrastructure.content.repositories import SqlDeckRepository
from fsrs_cards_api.infrastructure.documents.models import (
    document_tags,
    documents,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs
from fsrs_cards_api.infrastructure.reviews.models import (
    card_presentation_options,
    card_presentations,
)
from fsrs_cards_api.infrastructure.sessions.models import review_session_items
from fsrs_cards_api.infrastructure.statistics.projections import (
    rebuild_user as rebuild_statistics_projections,
)
from fsrs_cards_api.modules.content.deletion import USER
from fsrs_cards_api.modules.content.models import CardDefinition
from fsrs_cards_api.modules.content.search_projection import deck_paths
from fsrs_cards_api.modules.recycle_bin.models import (
    BlockedReason,
    KindFilter,
    PurgeCounts,
    RecycleBinEntry,
    RecycleBinPage,
)

_CHUNK = 500


def _chunks(values: Sequence[UUID], size: int = _CHUNK) -> Iterable[Sequence[UUID]]:
    for start in range(0, len(values), size):
        yield values[start : start + size]


class SqlRecycleBinRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    # -- listing ---------------------------------------------------------

    def _keys_query(
        self,
        user_id: UserId,
        *,
        kind: KindFilter,
        query: str | None,
    ) -> Any:
        folded = query.strip().casefold() if query else None
        note_select = select(
            literal("note").label("kind"),
            notes.c.note_id.label("entity_id"),
            notes.c.deleted_at.label("deleted_at"),
        ).where(
            notes.c.user_id == user_id,
            notes.c.deleted_at.is_not(None),
            notes.c.deleted_reason == USER,
        )
        card_select = (
            select(
                literal("card").label("kind"),
                card_definitions.c.card_definition_id.label("entity_id"),
                card_definitions.c.deleted_at.label("deleted_at"),
            )
            .join(
                notes,
                (notes.c.user_id == card_definitions.c.user_id)
                & (notes.c.note_id == card_definitions.c.note_id),
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.deleted_at.is_not(None),
                card_definitions.c.deleted_reason == USER,
                or_(
                    notes.c.deleted_at.is_(None),
                    # A card removed before its note keeps its own entry even
                    # while the note is in the bin; cards deleted with the note
                    # share its batch and are represented by the note entry.
                    card_definitions.c.deletion_batch_id
                    != notes.c.deletion_batch_id,
                ),
            )
        )
        document_select = select(
            literal("document").label("kind"),
            documents.c.document_id.label("entity_id"),
            documents.c.deleted_at.label("deleted_at"),
        ).where(
            documents.c.user_id == user_id,
            documents.c.deleted_at.is_not(None),
        )
        if folded is not None:
            note_select = note_select.where(
                notes.c.search_text_fold.like(f"%{folded}%")
            )
            card_select = card_select.where(
                notes.c.search_text_fold.like(f"%{folded}%")
            )
            document_select = document_select.where(
                func.lower(documents.c.title).like(f"%{folded}%")
            )
        if kind == "notes":
            return note_select
        if kind == "cards":
            return card_select
        if kind == "documents":
            return document_select
        return union_all(note_select, card_select, document_select)

    def list_page(
        self,
        user_id: UserId,
        *,
        kind: KindFilter,
        query: str | None,
        limit: int,
        offset: int,
    ) -> RecycleBinPage:
        keys = self._keys_query(user_id, kind=kind, query=query).subquery()
        total = int(
            self._session.execute(
                select(func.count()).select_from(keys)
            ).scalar_one()
        )
        note_count = int(
            self._session.execute(
                select(func.count())
                .select_from(notes)
                .where(
                    notes.c.user_id == user_id,
                    notes.c.deleted_at.is_not(None),
                    notes.c.deleted_reason == USER,
                )
            ).scalar_one()
        )
        card_count = int(
            self._session.execute(
                select(func.count())
                .select_from(card_definitions)
                .join(
                    notes,
                    (notes.c.user_id == card_definitions.c.user_id)
                    & (notes.c.note_id == card_definitions.c.note_id),
                )
                .where(
                    card_definitions.c.user_id == user_id,
                    card_definitions.c.deleted_at.is_not(None),
                    card_definitions.c.deleted_reason == USER,
                    or_(
                        notes.c.deleted_at.is_(None),
                        card_definitions.c.deletion_batch_id
                        != notes.c.deletion_batch_id,
                    ),
                )
            ).scalar_one()
        )
        document_count = int(
            self._session.execute(
                select(func.count())
                .select_from(documents)
                .where(
                    documents.c.user_id == user_id,
                    documents.c.deleted_at.is_not(None),
                )
            ).scalar_one()
        )
        rows = self._session.execute(
            select(keys)
            .order_by(
                keys.c.deleted_at.desc(),
                keys.c.kind,
                keys.c.entity_id,
            )
            .limit(limit)
            .offset(offset)
        ).mappings().all()
        if not rows:
            return RecycleBinPage(
                entries=(),
                total=total,
                note_count=note_count,
                card_count=card_count,
                document_count=document_count,
            )

        note_ids = [row["entity_id"] for row in rows if row["kind"] == "note"]
        definition_ids = [
            row["entity_id"] for row in rows if row["kind"] == "card"
        ]
        document_ids = [
            row["entity_id"] for row in rows if row["kind"] == "document"
        ]
        user_decks = SqlDeckRepository(self._session).list_for_user(
            user_id, include_deleted=True
        )
        deck_map = deck_paths(user_decks)
        deleted_decks = {
            deck.id for deck in user_decks if deck.deleted_at is not None
        }

        entries: dict[tuple[str, UUID], RecycleBinEntry] = {}
        if note_ids:
            batch_count = (
                select(func.count())
                .select_from(card_definitions)
                .where(
                    card_definitions.c.user_id == notes.c.user_id,
                    card_definitions.c.note_id == notes.c.note_id,
                    card_definitions.c.deleted_at.is_not(None),
                    card_definitions.c.deletion_batch_id
                    == notes.c.deletion_batch_id,
                )
                .correlate(notes)
                .scalar_subquery()
            )
            note_rows = self._session.execute(
                select(
                    notes.c.note_id,
                    notes.c.deck_id,
                    notes.c.fields,
                    notes.c.deleted_at,
                    note_types.c.name.label("note_type_name"),
                    note_type_fields.c.name.label("sort_field_name"),
                    batch_count.label("card_count"),
                )
                .join(
                    note_types,
                    note_types.c.note_type_id == notes.c.note_type_id,
                )
                .outerjoin(
                    note_type_fields,
                    (note_type_fields.c.note_type_id == notes.c.note_type_id)
                    & (
                        note_type_fields.c.ordinal
                        == note_types.c.sort_field_ordinal
                    ),
                )
                .where(
                    notes.c.user_id == user_id,
                    notes.c.note_id.in_(note_ids),
                )
            ).mappings()
            for row in note_rows:
                deck_id = row["deck_id"]
                entries[("note", row["note_id"])] = RecycleBinEntry(
                    kind="note",
                    entry_id=row["note_id"],
                    note_id=row["note_id"],
                    card_id=None,
                    card_definition_id=None,
                    title=_title(row["fields"], row["sort_field_name"]),
                    deck_id=deck_id,
                    deck_path=deck_map.get(deck_id, ""),
                    note_type_name=str(row["note_type_name"]),
                    template_name=None,
                    card_count=int(row["card_count"]),
                    deleted_at=row["deleted_at"],
                    blocked_reason=(
                        "deck_deleted" if deck_id in deleted_decks else None
                    ),
                )

        if definition_ids:
            active_binding = card_definitions.alias("active_binding")
            card_rows = self._session.execute(
                select(
                    card_definitions.c.card_definition_id,
                    card_definitions.c.fsrs_card_id,
                    card_definitions.c.note_id,
                    card_definitions.c.deleted_at,
                    card_templates.c.name.label("template_name"),
                    card_templates.c.note_type_id.label("template_note_type_id"),
                    card_templates.c.deleted_at.label("template_deleted_at"),
                    notes.c.note_type_id.label("note_type_id"),
                    notes.c.deleted_at.label("note_deleted_at"),
                    notes.c.deck_id,
                    notes.c.fields,
                    note_types.c.name.label("note_type_name"),
                    note_type_fields.c.name.label("sort_field_name"),
                    exists(
                        select(literal(1)).where(
                            active_binding.c.user_id
                            == card_definitions.c.user_id,
                            active_binding.c.note_id
                            == card_definitions.c.note_id,
                            active_binding.c.template_id
                            == card_definitions.c.template_id,
                            active_binding.c.ordinal
                            == card_definitions.c.ordinal,
                            active_binding.c.deleted_at.is_(None),
                        )
                    ).label("has_active_binding"),
                )
                .join(
                    notes,
                    (notes.c.user_id == card_definitions.c.user_id)
                    & (notes.c.note_id == card_definitions.c.note_id),
                )
                .join(
                    card_templates,
                    card_templates.c.template_id == card_definitions.c.template_id,
                )
                .join(
                    note_types,
                    note_types.c.note_type_id == notes.c.note_type_id,
                )
                .outerjoin(
                    note_type_fields,
                    (note_type_fields.c.note_type_id == notes.c.note_type_id)
                    & (
                        note_type_fields.c.ordinal
                        == note_types.c.sort_field_ordinal
                    ),
                )
                .where(
                    card_definitions.c.user_id == user_id,
                    card_definitions.c.card_definition_id.in_(definition_ids),
                )
            ).mappings()
            for row in card_rows:
                deck_id = row["deck_id"]
                template_removed = (
                    row["template_deleted_at"] is not None
                    or row["template_note_type_id"] != row["note_type_id"]
                )
                blocked: BlockedReason | None = None
                if row["note_deleted_at"] is not None:
                    blocked = "note_deleted"
                elif template_removed:
                    blocked = "template_removed"
                elif deck_id in deleted_decks:
                    blocked = "deck_deleted"
                elif row["has_active_binding"]:
                    # A type conversion recreated this card's binding while the
                    # deleted card waited in the bin.
                    blocked = "card_exists"
                entries[("card", row["card_definition_id"])] = RecycleBinEntry(
                    kind="card",
                    entry_id=row["card_definition_id"],
                    note_id=row["note_id"],
                    card_id=row["fsrs_card_id"],
                    card_definition_id=row["card_definition_id"],
                    title=_title(row["fields"], row["sort_field_name"]),
                    deck_id=deck_id,
                    deck_path=deck_map.get(deck_id, ""),
                    note_type_name=str(row["note_type_name"]),
                    template_name=str(row["template_name"]),
                    card_count=1,
                    deleted_at=row["deleted_at"],
                    blocked_reason=blocked,
                )

        if document_ids:
            document_rows = self._session.execute(
                select(
                    documents.c.document_id,
                    documents.c.title,
                    documents.c.deleted_at,
                ).where(
                    documents.c.user_id == user_id,
                    documents.c.document_id.in_(document_ids),
                )
            ).mappings()
            for row in document_rows:
                entries[("document", row["document_id"])] = RecycleBinEntry(
                    kind="document",
                    entry_id=row["document_id"],
                    note_id=None,
                    card_id=None,
                    card_definition_id=None,
                    title=str(row["title"]),
                    deck_id=None,
                    deck_path=None,
                    note_type_name=None,
                    template_name=None,
                    card_count=0,
                    deleted_at=row["deleted_at"],
                    blocked_reason=None,
                )

        ordered = tuple(
            entries[(row["kind"], row["entity_id"])]
            for row in rows
            if (row["kind"], row["entity_id"]) in entries
        )
        return RecycleBinPage(
            entries=ordered,
            total=total,
            note_count=note_count,
            card_count=card_count,
            document_count=document_count,
        )

    # -- restore lookups -------------------------------------------------

    def list_deleted_note_ids(self, user_id: UserId) -> tuple[UUID, ...]:
        return tuple(
            self._session.execute(
                select(notes.c.note_id).where(
                    notes.c.user_id == user_id,
                    notes.c.deleted_at.is_not(None),
                    notes.c.deleted_reason == USER,
                )
            ).scalars()
        )

    def list_deleted_document_ids(self, user_id: UserId) -> tuple[UUID, ...]:
        return tuple(
            self._session.execute(
                select(documents.c.document_id).where(
                    documents.c.user_id == user_id,
                    documents.c.deleted_at.is_not(None),
                )
            ).scalars()
        )

    def restore_document(
        self,
        user_id: UserId,
        document_id: UUID,
        now: datetime,
    ) -> bool:
        result = self._session.execute(
            update(documents)
            .where(
                documents.c.user_id == user_id,
                documents.c.document_id == document_id,
                documents.c.deleted_at.is_not(None),
            )
            .values(deleted_at=None, updated_at=now)
        )
        return bool(getattr(result, "rowcount", 0))

    def purge_document(self, user_id: UserId, document_id: UUID) -> bool:
        deleted = self._session.execute(
            delete(documents).where(
                documents.c.user_id == user_id,
                documents.c.document_id == document_id,
                documents.c.deleted_at.is_not(None),
            )
        )
        if not bool(getattr(deleted, "rowcount", 0)):
            return False
        self._session.execute(
            delete(document_tags).where(
                document_tags.c.user_id == user_id,
                document_tags.c.document_id == document_id,
            )
        )
        return True

    def list_deleted_card_definition_ids(
        self, user_id: UserId
    ) -> tuple[UUID, ...]:
        return tuple(
            self._session.execute(
                select(card_definitions.c.card_definition_id)
                .join(
                    notes,
                    (notes.c.user_id == card_definitions.c.user_id)
                    & (notes.c.note_id == card_definitions.c.note_id),
                )
                .where(
                    card_definitions.c.user_id == user_id,
                    card_definitions.c.deleted_at.is_not(None),
                    card_definitions.c.deleted_reason == USER,
                    or_(
                        notes.c.deleted_at.is_(None),
                        card_definitions.c.deletion_batch_id
                        != notes.c.deletion_batch_id,
                    ),
                )
            ).scalars()
        )

    def definitions_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> Sequence[CardDefinition]:
        rows = self._session.execute(
            select(card_definitions, card_templates.c.key)
            .join(
                card_templates,
                card_templates.c.template_id == card_definitions.c.template_id,
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.note_id == note_id,
            )
            .order_by(card_definitions.c.ordinal)
        ).mappings()
        return tuple(
            card_definition_from_row(row, str(row["key"])) for row in rows
        )

    def template_state(
        self,
        user_id: UserId,
        template_id: UUID,
    ) -> tuple[UUID, datetime | None] | None:
        row = self._session.execute(
            select(
                card_templates.c.note_type_id,
                card_templates.c.deleted_at,
            )
            .join(
                note_types,
                note_types.c.note_type_id == card_templates.c.note_type_id,
            )
            .where(
                card_templates.c.template_id == template_id,
                or_(
                    note_types.c.user_id == user_id,
                    note_types.c.user_id.is_(None),
                ),
            )
        ).first()
        if row is None:
            return None
        return row[0], row[1]

    def has_active_binding(
        self,
        user_id: UserId,
        *,
        note_id: UUID,
        template_id: UUID,
        ordinal: int,
    ) -> bool:
        return (
            self._session.execute(
                select(card_definitions.c.card_definition_id)
                .where(
                    card_definitions.c.user_id == user_id,
                    card_definitions.c.note_id == note_id,
                    card_definitions.c.template_id == template_id,
                    card_definitions.c.ordinal == ordinal,
                    card_definitions.c.deleted_at.is_(None),
                )
                .limit(1)
            ).first()
            is not None
        )

    def lock_note(self, user_id: UserId, note_id: UUID) -> None:
        self._session.execute(
            select(notes.c.note_id)
            .where(notes.c.user_id == user_id, notes.c.note_id == note_id)
            .with_for_update()
        )

    def lock_definition(self, user_id: UserId, definition_id: UUID) -> None:
        self._session.execute(
            select(card_definitions.c.card_definition_id)
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.card_definition_id == definition_id,
            )
            .with_for_update()
        )

    # -- permanent purge -------------------------------------------------

    def purge_note(self, user_id: UserId, note_id: UUID) -> PurgeCounts:
        statement = select(notes.c.note_id).where(
            notes.c.user_id == user_id,
            notes.c.note_id == note_id,
            notes.c.deleted_at.is_not(None),
        )
        if self._session.get_bind().dialect.name == "postgresql":
            statement = statement.with_for_update()
        if self._session.execute(statement).scalar_one_or_none() is None:
            return PurgeCounts(card_ids=(), review_logs_deleted=0)
        card_ids = tuple(
            self._session.execute(
                select(card_definitions.c.fsrs_card_id).where(
                    card_definitions.c.user_id == user_id,
                    card_definitions.c.note_id == note_id,
                )
            ).scalars()
        )
        option_ids = tuple(
            self._session.execute(
                select(note_options.c.option_id).where(
                    note_options.c.user_id == user_id,
                    note_options.c.note_id == note_id,
                )
            ).scalars()
        )
        log_count = self._count_logs(user_id, card_ids)
        presentation_ids = self._presentation_ids(
            user_id, card_ids=card_ids, option_ids=option_ids
        )
        self._delete_by_ids(
            card_presentation_options,
            card_presentation_options.c.presentation_id,
            presentation_ids,
        )
        self._delete_by_ids(
            card_presentation_options,
            card_presentation_options.c.option_id,
            option_ids,
        )
        self._delete_by_ids(
            card_presentations,
            card_presentations.c.card_id,
            card_ids,
            user_id=user_id,
        )
        self._delete_by_ids(
            card_presentations,
            card_presentations.c.selected_option_id,
            option_ids,
            user_id=user_id,
        )
        self._delete_by_ids(
            review_session_items,
            review_session_items.c.card_id,
            card_ids,
            user_id=user_id,
        )
        self._delete_by_ids(
            review_logs, review_logs.c.card_id, card_ids, user_id=user_id
        )
        self._delete_card_side_rows(user_id, card_ids)
        self._session.execute(
            delete(card_definitions).where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.note_id == note_id,
            )
        )
        self._delete_by_ids(cards, cards.c.card_id, card_ids, user_id=user_id)
        self._delete_by_ids(
            browser_cards, browser_cards.c.note_id, (note_id,), user_id=user_id
        )
        self._delete_by_ids(
            note_search_fields,
            note_search_fields.c.note_id,
            (note_id,),
            user_id=user_id,
        )
        self._delete_by_ids(
            note_tags, note_tags.c.note_id, (note_id,), user_id=user_id
        )
        self._delete_by_ids(
            note_options, note_options.c.note_id, (note_id,), user_id=user_id
        )
        self._session.execute(
            delete(notes).where(
                notes.c.user_id == user_id,
                notes.c.note_id == note_id,
            )
        )
        return PurgeCounts(card_ids=card_ids, review_logs_deleted=log_count)

    def purge_card(
        self, user_id: UserId, definition_id: UUID
    ) -> PurgeCounts:
        statement = select(
            card_definitions.c.fsrs_card_id,
            card_definitions.c.note_id,
        ).where(
            card_definitions.c.user_id == user_id,
            card_definitions.c.card_definition_id == definition_id,
            card_definitions.c.deleted_at.is_not(None),
        )
        if self._session.get_bind().dialect.name == "postgresql":
            statement = statement.with_for_update()
        row = self._session.execute(statement).first()
        if row is None:
            return PurgeCounts(card_ids=(), review_logs_deleted=0)
        card_ids = (row[0],)
        log_count = self._count_logs(user_id, card_ids)
        presentation_ids = self._presentation_ids(
            user_id, card_ids=card_ids, option_ids=()
        )
        self._delete_by_ids(
            card_presentation_options,
            card_presentation_options.c.presentation_id,
            presentation_ids,
        )
        self._delete_by_ids(
            card_presentations,
            card_presentations.c.card_id,
            card_ids,
            user_id=user_id,
        )
        self._delete_by_ids(
            review_session_items,
            review_session_items.c.card_id,
            card_ids,
            user_id=user_id,
        )
        self._delete_by_ids(
            review_logs, review_logs.c.card_id, card_ids, user_id=user_id
        )
        self._delete_card_side_rows(user_id, card_ids)
        self._session.execute(
            delete(card_definitions).where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.card_definition_id == definition_id,
            )
        )
        self._delete_by_ids(cards, cards.c.card_id, card_ids, user_id=user_id)
        self._delete_by_ids(
            browser_cards,
            browser_cards.c.card_id,
            card_ids,
            user_id=user_id,
        )
        return PurgeCounts(card_ids=card_ids, review_logs_deleted=log_count)

    def rebuild_statistics(self, user_id: UserId) -> None:
        """Recompute the projection once for the completed purge operation."""
        rebuild_statistics_projections(self._session, user_id)

    def delete_orphaned_hidden_note_types(self, user_id: UserId) -> int:
        """Remove deleted custom types that no longer own any note or card.

        A custom type is hidden while its soft-deleted notes keep it alive.
        Purging those notes leaves a tombstone with nothing to preserve; the
        name should not stay reserved and the row should not be exported.
        Built-in defaults are shared rows and are never removed here.
        """
        hidden = select(note_type_prefs.c.note_type_id).where(
            note_type_prefs.c.user_id == user_id,
            note_type_prefs.c.hidden.is_(True),
        )
        has_note = (
            select(notes.c.note_id)
            .where(notes.c.note_type_id == note_types.c.note_type_id)
            .exists()
        )
        has_card = (
            select(card_definitions.c.card_definition_id)
            .join(
                card_templates,
                card_templates.c.template_id == card_definitions.c.template_id,
            )
            .where(card_templates.c.note_type_id == note_types.c.note_type_id)
            .exists()
        )
        orphan_ids = tuple(
            self._session.execute(
                select(note_types.c.note_type_id).where(
                    note_types.c.user_id == user_id,
                    note_types.c.note_type_id.in_(hidden),
                    ~has_note,
                    ~has_card,
                )
            ).scalars()
        )
        if not orphan_ids:
            return 0
        self._session.execute(
            delete(note_type_fields).where(
                note_type_fields.c.note_type_id.in_(orphan_ids)
            )
        )
        self._session.execute(
            delete(card_templates).where(
                card_templates.c.note_type_id.in_(orphan_ids)
            )
        )
        self._session.execute(
            delete(note_type_prefs).where(
                note_type_prefs.c.user_id == user_id,
                note_type_prefs.c.note_type_id.in_(orphan_ids),
            )
        )
        self._session.execute(
            delete(note_types).where(
                note_types.c.user_id == user_id,
                note_types.c.note_type_id.in_(orphan_ids),
            )
        )
        return len(orphan_ids)

    def _count_logs(self, user_id: UserId, card_ids: Sequence[UUID]) -> int:
        total = 0
        for chunk in _chunks(card_ids):
            total += int(
                self._session.execute(
                    select(func.count())
                    .select_from(review_logs)
                    .where(
                        review_logs.c.user_id == user_id,
                        review_logs.c.card_id.in_(chunk),
                    )
                ).scalar_one()
            )
        return total

    def _presentation_ids(
        self,
        user_id: UserId,
        *,
        card_ids: Sequence[UUID],
        option_ids: Sequence[UUID],
    ) -> tuple[UUID, ...]:
        found: set[UUID] = set()
        for chunk in _chunks(card_ids):
            found.update(
                self._session.execute(
                    select(card_presentations.c.presentation_id).where(
                        card_presentations.c.user_id == user_id,
                        card_presentations.c.card_id.in_(chunk),
                    )
                ).scalars()
            )
        for chunk in _chunks(option_ids):
            found.update(
                self._session.execute(
                    select(card_presentations.c.presentation_id).where(
                        card_presentations.c.user_id == user_id,
                        card_presentations.c.selected_option_id.in_(chunk),
                    )
                ).scalars()
            )
        return tuple(found)

    def _delete_card_side_rows(
        self, user_id: UserId, card_ids: Sequence[UUID]
    ) -> None:
        for table in (
            card_schedule_changes,
            group_members,
            card_importance,
            card_suspensions,
            card_flags,
            card_burials,
            card_skips,
        ):
            self._delete_by_ids(
                table, table.c.card_id, card_ids, user_id=user_id
            )

    def _delete_by_ids(
        self,
        table: Any,
        column: Any,
        values: Sequence[UUID],
        *,
        user_id: UserId | None = None,
    ) -> None:
        for chunk in _chunks(values):
            conditions = [column.in_(chunk)]
            if user_id is not None:
                conditions.append(table.c.user_id == user_id)
            self._session.execute(delete(table).where(*conditions))


def _title(raw_fields: object, sort_field_name: object) -> str:
    values = fields_values(
        raw_fields if isinstance(raw_fields, Mapping) else None
    )
    text = values.get(str(sort_field_name or ""), "").strip()
    return text or "(empty note)"
