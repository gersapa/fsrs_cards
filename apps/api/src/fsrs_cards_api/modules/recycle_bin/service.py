"""Content Recycle Bin: list, restore, and permanently purge notes and cards."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from typing import cast
from uuid import UUID

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.deletion import USER
from fsrs_cards_api.modules.content.ports import ContentUnitOfWorkFactory
from fsrs_cards_api.modules.retrieval.ports import RetrievalStore

from .errors import RecycleBinConflict
from .models import (
    BlockedEntry,
    EmptyOutcome,
    KindFilter,
    PurgeOutcome,
    RecycleBinPage,
    RestoreOutcome,
)
from .ports import RecycleBinUnitOfWork


def _unique(ids: Sequence[UUID]) -> tuple[UUID, ...]:
    seen: set[UUID] = set()
    ordered: list[UUID] = []
    for item in ids:
        if item not in seen:
            seen.add(item)
            ordered.append(item)
    return tuple(ordered)


class RecycleBinService:
    def __init__(
        self,
        uow_factory: ContentUnitOfWorkFactory,
        clock: Clock,
        retrieval_store: RetrievalStore | None = None,
    ) -> None:
        self._uow = uow_factory
        self._clock = clock
        self._retrieval = retrieval_store

    def list_entries(
        self,
        user_id: UserId,
        *,
        kind: KindFilter = "all",
        query: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> RecycleBinPage:
        with self._uow() as base:
            uow = cast(RecycleBinUnitOfWork, base)
            return uow.recycle_bin.list_page(
                user_id,
                kind=kind,
                query=query,
                limit=min(max(limit, 1), 200),
                offset=max(offset, 0),
            )

    def restore_notes(
        self, user_id: UserId, note_ids: Sequence[UUID]
    ) -> RestoreOutcome:
        now = self._clock.now_utc()
        restored: list[UUID] = []
        blocked: list[BlockedEntry] = []
        missing: list[UUID] = []
        restored_cards = 0
        with self._uow() as base:
            uow = cast(RecycleBinUnitOfWork, base)
            for note_id in _unique(note_ids):
                uow.recycle_bin.lock_note(user_id, note_id)
                note = uow.notes.get(user_id, note_id, include_deleted=True)
                if (
                    note is None
                    or note.deleted_at is None
                    or note.deleted_reason != USER
                    or note.deletion_batch_id is None
                ):
                    missing.append(note_id)
                    continue
                deck = uow.decks.get(user_id, note.deck_id)
                if deck is None or deck.deleted_at is not None:
                    blocked.append(
                        BlockedEntry(entry_id=note_id, reason="deck_deleted")
                    )
                    continue
                batch_id = note.deletion_batch_id
                uow.notes.save(
                    user_id,
                    replace(
                        note,
                        deleted_at=None,
                        deleted_reason=None,
                        deletion_batch_id=None,
                        updated_at=now,
                    ),
                )
                for definition in uow.recycle_bin.definitions_for_note(
                    user_id, note_id
                ):
                    if (
                        definition.deleted_at is None
                        or definition.deleted_reason != USER
                        or definition.deletion_batch_id != batch_id
                    ):
                        continue
                    state = uow.recycle_bin.template_state(
                        user_id, definition.template_id
                    )
                    if (
                        state is None
                        or state[1] is not None
                        or state[0] != note.note_type_id
                    ):
                        # The card type was removed or the note changed type;
                        # leave it in the bin as a card entry.
                        continue
                    uow.card_definitions.save(
                        user_id,
                        replace(
                            definition,
                            deleted_at=None,
                            deleted_reason=None,
                            deletion_batch_id=None,
                            updated_at=now,
                        ),
                    )
                    restored_cards += 1
                restored.append(note_id)
            self._commit(uow)
        return RestoreOutcome(
            restored=tuple(restored),
            blocked=tuple(blocked),
            missing=tuple(missing),
            restored_cards=restored_cards,
        )

    def restore_cards(
        self, user_id: UserId, definition_ids: Sequence[UUID]
    ) -> RestoreOutcome:
        now = self._clock.now_utc()
        restored: list[UUID] = []
        blocked: list[BlockedEntry] = []
        missing: list[UUID] = []
        with self._uow() as base:
            uow = cast(RecycleBinUnitOfWork, base)
            for definition_id in _unique(definition_ids):
                uow.recycle_bin.lock_definition(user_id, definition_id)
                definition = uow.card_definitions.get(user_id, definition_id)
                if (
                    definition is None
                    or definition.deleted_at is None
                    or definition.deleted_reason != USER
                ):
                    missing.append(definition_id)
                    continue
                note = uow.notes.get(
                    user_id, definition.note_id, include_deleted=True
                )
                if note is None or note.deleted_at is not None:
                    blocked.append(
                        BlockedEntry(
                            entry_id=definition_id, reason="note_deleted"
                        )
                    )
                    continue
                deck = uow.decks.get(user_id, note.deck_id)
                if deck is None or deck.deleted_at is not None:
                    blocked.append(
                        BlockedEntry(
                            entry_id=definition_id, reason="deck_deleted"
                        )
                    )
                    continue
                state = uow.recycle_bin.template_state(
                    user_id, definition.template_id
                )
                if (
                    state is None
                    or state[1] is not None
                    or state[0] != note.note_type_id
                ):
                    blocked.append(
                        BlockedEntry(
                            entry_id=definition_id, reason="template_removed"
                        )
                    )
                    continue
                if uow.recycle_bin.has_active_binding(
                    user_id,
                    note_id=definition.note_id,
                    template_id=definition.template_id,
                    ordinal=definition.ordinal,
                ):
                    blocked.append(
                        BlockedEntry(
                            entry_id=definition_id, reason="card_exists"
                        )
                    )
                    continue
                uow.card_definitions.save(
                    user_id,
                    replace(
                        definition,
                        deleted_at=None,
                        deleted_reason=None,
                        deletion_batch_id=None,
                        updated_at=now,
                    ),
                )
                restored.append(definition_id)
            self._commit(uow)
        return RestoreOutcome(
            restored=tuple(restored),
            blocked=tuple(blocked),
            missing=tuple(missing),
            restored_cards=len(restored),
        )

    def purge_notes(
        self, user_id: UserId, note_ids: Sequence[UUID]
    ) -> PurgeOutcome:
        purged: list[UUID] = []
        missing: list[UUID] = []
        purged_cards = 0
        logs = 0
        with self._uow() as base:
            uow = cast(RecycleBinUnitOfWork, base)
            for note_id in _unique(note_ids):
                uow.recycle_bin.lock_note(user_id, note_id)
                note = uow.notes.get(user_id, note_id, include_deleted=True)
                if (
                    note is None
                    or note.deleted_at is None
                    or note.deleted_reason != USER
                ):
                    missing.append(note_id)
                    continue
                counts = uow.recycle_bin.purge_note(user_id, note_id)
                purged_cards += counts.cards_purged
                logs += counts.review_logs_deleted
                purged.append(note_id)
            # A hidden custom type whose last deleted note is gone has nothing
            # left to preserve; free its name and remove the tombstone.
            uow.recycle_bin.delete_orphaned_hidden_note_types(user_id)
            if logs:
                uow.recycle_bin.rebuild_statistics(user_id)
            self._commit(uow)
        self._remove_vectors(user_id, purged)
        return PurgeOutcome(
            purged=tuple(purged),
            blocked=(),
            missing=tuple(missing),
            purged_cards=purged_cards,
            review_logs_deleted=logs,
        )

    def purge_cards(
        self, user_id: UserId, definition_ids: Sequence[UUID]
    ) -> PurgeOutcome:
        purged: list[UUID] = []
        missing: list[UUID] = []
        purged_cards = 0
        logs = 0
        with self._uow() as base:
            uow = cast(RecycleBinUnitOfWork, base)
            for definition_id in _unique(definition_ids):
                uow.recycle_bin.lock_definition(user_id, definition_id)
                definition = uow.card_definitions.get(user_id, definition_id)
                if (
                    definition is None
                    or definition.deleted_at is None
                    or definition.deleted_reason != USER
                ):
                    missing.append(definition_id)
                    continue
                counts = uow.recycle_bin.purge_card(user_id, definition_id)
                purged_cards += counts.cards_purged
                logs += counts.review_logs_deleted
                purged.append(definition_id)
            uow.recycle_bin.delete_orphaned_hidden_note_types(user_id)
            if logs:
                uow.recycle_bin.rebuild_statistics(user_id)
            self._commit(uow)
        return PurgeOutcome(
            purged=tuple(purged),
            blocked=(),
            missing=tuple(missing),
            purged_cards=purged_cards,
            review_logs_deleted=logs,
        )

    def restore_documents(
        self, user_id: UserId, document_ids: Sequence[UUID]
    ) -> RestoreOutcome:
        now = self._clock.now_utc()
        restored: list[UUID] = []
        missing: list[UUID] = []
        with self._uow() as base:
            uow = cast(RecycleBinUnitOfWork, base)
            for document_id in _unique(document_ids):
                if uow.recycle_bin.restore_document(user_id, document_id, now):
                    restored.append(document_id)
                else:
                    missing.append(document_id)
            self._commit(uow)
        return RestoreOutcome(
            restored=tuple(restored),
            blocked=(),
            missing=tuple(missing),
        )

    def purge_documents(
        self, user_id: UserId, document_ids: Sequence[UUID]
    ) -> PurgeOutcome:
        purged: list[UUID] = []
        missing: list[UUID] = []
        with self._uow() as base:
            uow = cast(RecycleBinUnitOfWork, base)
            for document_id in _unique(document_ids):
                if uow.recycle_bin.purge_document(user_id, document_id):
                    purged.append(document_id)
                else:
                    missing.append(document_id)
            self._commit(uow)
        return PurgeOutcome(
            purged=tuple(purged),
            blocked=(),
            missing=tuple(missing),
        )

    def empty(self, user_id: UserId) -> EmptyOutcome:
        notes_purged = 0
        cards_purged = 0
        documents_purged = 0
        logs = 0
        note_ids: tuple[UUID, ...]
        with self._uow() as base:
            uow = cast(RecycleBinUnitOfWork, base)
            note_ids = uow.recycle_bin.list_deleted_note_ids(user_id)
            for note_id in note_ids:
                counts = uow.recycle_bin.purge_note(user_id, note_id)
                notes_purged += 1
                cards_purged += counts.cards_purged
                logs += counts.review_logs_deleted
            definition_ids = uow.recycle_bin.list_deleted_card_definition_ids(
                user_id
            )
            for definition_id in definition_ids:
                counts = uow.recycle_bin.purge_card(user_id, definition_id)
                if counts.cards_purged:
                    cards_purged += counts.cards_purged
                    logs += counts.review_logs_deleted
            document_ids = uow.recycle_bin.list_deleted_document_ids(user_id)
            for document_id in document_ids:
                if uow.recycle_bin.purge_document(user_id, document_id):
                    documents_purged += 1
            uow.recycle_bin.delete_orphaned_hidden_note_types(user_id)
            if logs:
                uow.recycle_bin.rebuild_statistics(user_id)
            self._commit(uow)
        self._remove_vectors(user_id, note_ids)
        return EmptyOutcome(
            notes_purged=notes_purged,
            cards_purged=cards_purged,
            review_logs_deleted=logs,
            documents_purged=documents_purged,
        )

    def _commit(self, uow: RecycleBinUnitOfWork) -> None:
        try:
            uow.commit()
        except Exception as exc:  # noqa: BLE001 - surface one envelope code
            raise RecycleBinConflict() from exc

    def _remove_vectors(self, user_id: UserId, note_ids: Sequence[UUID]) -> None:
        if self._retrieval is None or not note_ids:
            return
        try:
            self._retrieval.delete_notes(user_id, tuple(note_ids))
        except Exception:  # noqa: BLE001 - derived cache only
            return
