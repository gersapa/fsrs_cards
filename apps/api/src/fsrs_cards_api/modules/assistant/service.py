"""Assistant proposal service: validate, store, approve, reject, and undo.

The model never writes through this service directly. ``create_batch`` only
stores drafts; ``approve_batch`` is the human-approved application step and
runs the existing content service inside one unit of work.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import replace
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID, uuid4, uuid5

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import PresetId, UserId

from fsrs_cards_api.modules.content.deletion import UNDO
from fsrs_cards_api.modules.content.errors import ContentError, InvalidNote
from fsrs_cards_api.modules.content.importance import INT_TO_TIER, validate_tier
from fsrs_cards_api.modules.content.models import CreateNoteCommand, Deck
from fsrs_cards_api.modules.content.note_tags import normalize_note_tags
from fsrs_cards_api.modules.content.service import ContentService

from .errors import (
    ProposalConflict,
    ProposalLimitExceeded,
    ProposalNotFound,
    ProposalRateLimited,
    SelectionEmpty,
)
from .models import (
    CreateDeckProposalCommand,
    CreateMovesProposalCommand,
    CreateNoteProposal,
    CreateProposalBatchCommand,
    CreateTagProposalCommand,
    CreateUpdateProposalCommand,
    FieldRewrite,
    InboxDeckCount,
    InboxSummary,
    NewDeck,
    ProposalBatch,
    ProposalEvent,
    ProposalItem,
    SelectionNote,
    SelectionPage,
    SelectionScope,
)
from .ports import AssistantUnitOfWork

CREATE_NOTES = "create_notes"
TAG_KINDS = frozenset({"add_tags", "remove_tags", "replace_tags"})
PROVENANCE_TAG = "ai::generated"
MAX_BATCH_ITEMS = 20
MAX_LIST_BATCHES = 200
MAX_TAG_NOTES = 2_000
MAX_MOVE_NOTES = 2_000
MAX_DECK_ITEMS = 20
# A bulk job is client-driven and creates one batch per slice. This per-user
# hourly cap bounds a runaway loop even when a token is used directly.
MAX_BATCHES_PER_HOUR = 60
MAX_SELECTION_PAGE = 50
SELECTION_PREVIEW_CHARS = 600
# A fixed namespace keeps a proposal item's generated GUID stable across a
# retried approval, so a crash between the note write and the status update
# cannot create the note twice.
PROPOSAL_GUID_NAMESPACE = UUID("6f6d4f4a-6a5f-4f4c-9c2e-2c7d1f4a9b10")


def _selection_preview(fields: Mapping[str, str]) -> str:
    for value in fields.values():
        text = " ".join(value.split())
        if text:
            return text[:SELECTION_PREVIEW_CHARS]
    return "(empty note)"


def _label_for(proposal: CreateNoteProposal) -> str:
    if proposal.label:
        return proposal.label[:120]
    for value in proposal.fields.values():
        text = " ".join(value.split())
        if text:
            return text[:120]
    return "Untitled draft"


def _deck_path_map(decks: Sequence[Deck]) -> dict[UUID, str]:
    """Resolve every deck's ``Parent::Child`` path from one deck read."""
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


def _json_payload(proposal: CreateNoteProposal, tags: tuple[str, ...]) -> dict[str, Any]:
    return {
        "deck_id": str(proposal.deck_id),
        "note_type": proposal.note_type_key,
        "fields": dict(proposal.fields),
        "tags": list(tags),
        "importance_tier": INT_TO_TIER[proposal.importance_tier],
        "retention_override": proposal.retention_override,
    }


class ProposalService:
    def __init__(
        self,
        unit_of_work: Callable[[], AssistantUnitOfWork],
        content: ContentService,
        clock: Clock,
    ) -> None:
        self._uow = unit_of_work
        self._content = content
        self._clock = clock

    # -- creation ----------------------------------------------------------

    def create_batch(
        self,
        user_id: UserId,
        command: CreateProposalBatchCommand,
    ) -> ProposalBatch:
        if not 1 <= len(command.items) <= MAX_BATCH_ITEMS:
            raise ProposalLimitExceeded(
                f"a batch must contain 1 to {MAX_BATCH_ITEMS} items"
            )
        now = self._clock.now_utc()
        with self._uow() as uow:
            existing = uow.proposals.get_batch_by_client_request(
                user_id,
                command.client_request_id,
            )
            if existing is not None:
                return existing

            self._check_rate_limit(uow, user_id, now)
            batch_id = uuid4()
            items = tuple(
                self._build_item(
                    uow,
                    user_id,
                    batch_id,
                    ordinal,
                    proposal,
                    command.provenance_tag,
                    now,
                )
                for ordinal, proposal in enumerate(command.items)
            )
            all_ok = all(item.status == "pending" for item in items)
            batch = ProposalBatch(
                batch_id=batch_id,
                user_id=user_id,
                client_request_id=command.client_request_id,
                kind=CREATE_NOTES,
                status="pending" if all_ok else "needs_fix",
                title=command.title[:200],
                source_provider=command.source_provider,
                source_model=command.source_model,
                context_hash=command.context_hash,
                created_at=now,
                decided_at=None,
                applied_at=None,
                error=None if all_ok else "One or more drafts need attention.",
                items=items,
            )
            uow.proposals.add_batch(batch)
            for item in items:
                uow.proposals.add_item(item)
            self._event(
                uow,
                user_id,
                batch_id,
                None,
                "created",
                {"items": len(items), "status": batch.status},
                now,
            )
            uow.commit()
            return batch

    def _build_item(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch_id: UUID,
        ordinal: int,
        proposal: CreateNoteProposal,
        provenance_tag: bool,
        now: datetime,
    ) -> ProposalItem:
        tags = self._tags_for(proposal, provenance_tag)
        payload = _json_payload(proposal, tags)
        command = CreateNoteCommand(
            note_type_key=proposal.note_type_key,
            deck_id=proposal.deck_id,
            fields=dict(proposal.fields),
            tags=tags,
            importance_tier=proposal.importance_tier,
            retention_override=proposal.retention_override,
        )
        try:
            preview = self._content.preview_note_in_uow(uow, user_id, command)
        except ContentError as exc:
            return ProposalItem(
                item_id=uuid4(),
                batch_id=batch_id,
                user_id=user_id,
                ordinal=ordinal,
                kind=CREATE_NOTES,
                status="invalid",
                payload=payload,
                validation={"ok": False, "error": str(exc)},
                before=None,
                result=None,
                target_note_id=None,
                target_deck_id=proposal.deck_id,
                target_note_type_id=None,
                label=_label_for(proposal),
                content_hash=None,
                created_at=now,
                decided_at=None,
            )
        return ProposalItem(
            item_id=uuid4(),
            batch_id=batch_id,
            user_id=user_id,
            ordinal=ordinal,
            kind=CREATE_NOTES,
            status="pending",
            payload=payload,
            validation={
                "ok": True,
                "card_count": preview.card_count,
                "fields": dict(preview.fields),
                "tags": list(preview.tags),
                "duplicate_note_id": (
                    str(preview.duplicate_note_id)
                    if preview.duplicate_note_id is not None
                    else None
                ),
            },
            before=None,
            result=None,
            target_note_id=None,
            target_deck_id=preview.deck_id,
            target_note_type_id=preview.note_type_id,
            label=_label_for(proposal),
            content_hash=preview.content_hash,
            created_at=now,
            decided_at=None,
        )

    @staticmethod
    def _tags_for(
        proposal: CreateNoteProposal,
        provenance_tag: bool,
    ) -> tuple[str, ...]:
        tags = [tag for tag in proposal.tags if tag.strip()]
        if provenance_tag and not any(
            tag.strip().lower() == PROVENANCE_TAG for tag in tags
        ):
            tags.append(PROVENANCE_TAG)
        return tuple(tags)

    # -- reads -------------------------------------------------------------

    def get_batch(self, user_id: UserId, batch_id: UUID) -> ProposalBatch:
        with self._uow() as uow:
            batch = uow.proposals.get_batch(user_id, batch_id)
            if batch is None:
                raise ProposalNotFound(batch_id)
            return batch

    def list_batches(
        self,
        user_id: UserId,
        *,
        status: str | None = None,
        deck_id: UUID | None = None,
        limit: int = 50,
    ) -> tuple[ProposalBatch, ...]:
        with self._uow() as uow:
            batches = uow.proposals.list_batches(
                user_id,
                status=status,
                limit=limit,
            )
            if deck_id is not None:
                batches = tuple(
                    batch
                    for batch in batches
                    if any(
                        item.target_deck_id == deck_id for item in batch.items
                    )
                )
            return tuple(batches)

    def inbox_summary(self, user_id: UserId) -> InboxSummary:
        with self._uow() as uow:
            batches = tuple(
                batch
                for status in ("pending", "needs_fix")
                for batch in uow.proposals.list_batches(
                    user_id,
                    status=status,
                    limit=MAX_LIST_BATCHES,
                )
            )
            grouped: dict[UUID | None, dict[str, Any]] = {}
            by_kind: dict[str, int] = {}
            pending_items = 0
            for batch in batches:
                by_kind[batch.kind] = by_kind.get(batch.kind, 0) + sum(
                    1
                    for item in batch.items
                    if item.status in ("pending", "invalid")
                )
                for item in batch.items:
                    if item.status not in ("pending", "invalid"):
                        continue
                    pending_items += 1
                    key = item.target_deck_id
                    entry = grouped.setdefault(
                        key,
                        {"items": 0, "batches": set(), "kinds": set()},
                    )
                    entry["items"] += 1
                    entry["batches"].add(batch.batch_id)
                    entry["kinds"].add(item.kind)

            by_deck: list[InboxDeckCount] = []
            for deck_id, entry in grouped.items():
                if deck_id is None:
                    if entry["kinds"] == {"create_deck"}:
                        name, path = "New decks", "New decks"
                    else:
                        name, path = "Multiple decks", "Multiple decks"
                else:
                    deck = uow.decks.get(user_id, deck_id)
                    if deck is None:
                        name, path = "Deleted deck", "Deleted deck"
                    else:
                        chain = uow.decks.list_ancestors(user_id, deck_id)
                        names = [row.name for row in reversed(tuple(chain))]
                        name = deck.name
                        path = " > ".join(names) if names else deck.name
                by_deck.append(
                    InboxDeckCount(
                        deck_id=deck_id,
                        deck_name=name,
                        deck_path=path,
                        pending_items=int(entry["items"]),
                        batch_ids=tuple(sorted(entry["batches"], key=str)),
                    )
                )
            by_deck.sort(key=lambda row: (row.deck_path.lower(), row.pending_items))
            return InboxSummary(
                pending_batches=len(batches),
                pending_items=pending_items,
                by_deck=tuple(by_deck),
                by_kind=by_kind,
            )

    def get_selection(
        self,
        user_id: UserId,
        scope: SelectionScope,
        *,
        offset: int = 0,
        limit: int = 20,
    ) -> SelectionPage:
        ids = self._scope_ids(user_id, scope)
        total = len(ids)
        page_limit = max(1, min(limit, MAX_SELECTION_PAGE))
        page_offset = max(0, offset)
        page = ids[page_offset : page_offset + page_limit]
        items: list[SelectionNote] = []
        for note_id in page:
            try:
                doc = self._content.get_index_document(user_id, note_id)
            except ContentError:
                continue
            items.append(
                SelectionNote(
                    note_id=doc.note_id,
                    note_type_key=doc.note_type_key,
                    deck_id=doc.deck_id,
                    preview=_selection_preview(doc.fields),
                    tags=doc.tags,
                )
            )
        return SelectionPage(
            total=total,
            offset=page_offset,
            limit=page_limit,
            has_more=page_offset + page_limit < total,
            items=tuple(items),
        )

    def _scope_ids(
        self,
        user_id: UserId,
        scope: SelectionScope,
    ) -> tuple[UUID, ...]:
        if scope.note_ids:
            hashes = self._content.note_hashes(user_id)
            missing = [note_id for note_id in scope.note_ids if note_id not in hashes]
            if missing:
                raise SelectionEmpty(
                    f"{len(missing)} selected notes no longer exist"
                )
            return tuple(dict.fromkeys(scope.note_ids))
        query = scope.query.strip()
        if query:
            ids = self._content.note_ids_for_query(user_id, query)
            if not ids:
                raise SelectionEmpty("the selection query matches no notes")
            return ids
        raise SelectionEmpty("there is no active selection")

    def create_tag_batch(
        self,
        user_id: UserId,
        command: CreateTagProposalCommand,
    ) -> ProposalBatch:
        if command.mode not in ("add", "remove", "replace"):
            raise InvalidNote("tag mode must be add, remove, or replace")
        if not 1 <= len(command.tags) <= 20:
            raise ProposalLimitExceeded(
                "a tag proposal needs 1 to 20 tags"
            )
        tags = normalize_note_tags(command.tags)
        if not tags:
            raise InvalidNote("a tag proposal needs at least one tag")
        with self._uow() as uow:
            existing = uow.proposals.get_batch_by_client_request(
                user_id,
                command.client_request_id,
            )
            if existing is not None:
                return existing

        if command.note_ids:
            requested = tuple(dict.fromkeys(command.note_ids))
        elif command.query.strip():
            requested = self._content.note_ids_for_query(
                user_id,
                command.query,
            )
        elif command.selection is not None:
            requested = self._scope_ids(user_id, command.selection)
        else:
            raise SelectionEmpty(
                "provide note_ids, query, or an active selection"
            )
        if command.selection is not None:
            allowed = set(self._scope_ids(user_id, command.selection))
            requested = tuple(note_id for note_id in requested if note_id in allowed)
        requested = tuple(dict.fromkeys(requested))
        if not requested:
            raise SelectionEmpty("the requested notes are outside the selection")
        if len(requested) > MAX_TAG_NOTES:
            raise ProposalLimitExceeded(
                f"a tag proposal may cover at most {MAX_TAG_NOTES} notes; "
                "narrow the selection"
            )
        hashes = self._content.note_hashes(user_id)
        missing = [note_id for note_id in requested if note_id not in hashes]
        if missing:
            raise SelectionEmpty(f"{len(missing)} notes no longer exist")

        sample: list[dict[str, Any]] = []
        for note_id in requested[:20]:
            try:
                doc = self._content.get_index_document(user_id, note_id)
            except ContentError:
                continue
            sample.append(
                {
                    "note_id": str(doc.note_id),
                    "preview": _selection_preview(doc.fields),
                    "tags": list(doc.tags),
                }
            )

        kind = {
            "add": "add_tags",
            "remove": "remove_tags",
            "replace": "replace_tags",
        }[command.mode]
        now = self._clock.now_utc()
        batch_id = uuid4()
        title = command.title.strip()[:200] or f"Tag {len(requested)} notes"
        label = f"{len(requested)} note{'s' if len(requested) != 1 else ''}"
        payload = {
            "mode": command.mode,
            "tags": list(tags),
            "note_ids": [str(note_id) for note_id in requested],
            "query": command.query,
        }
        item = ProposalItem(
            item_id=uuid4(),
            batch_id=batch_id,
            user_id=user_id,
            ordinal=0,
            kind=kind,
            status="pending",
            payload=payload,
            validation={
                "ok": True,
                "note_count": len(requested),
                "sample": sample,
            },
            before=None,
            result=None,
            target_note_id=None,
            target_deck_id=None,
            target_note_type_id=None,
            label=label,
            content_hash=None,
            created_at=now,
            decided_at=None,
        )
        batch = ProposalBatch(
            batch_id=batch_id,
            user_id=user_id,
            client_request_id=command.client_request_id,
            kind=kind,
            status="pending",
            title=title,
            source_provider=None,
            source_model=None,
            context_hash=None,
            created_at=now,
            decided_at=None,
            applied_at=None,
            error=None,
            items=(item,),
        )
        with self._uow() as uow:
            existing = uow.proposals.get_batch_by_client_request(
                user_id,
                command.client_request_id,
            )
            if existing is not None:
                return existing
            self._check_rate_limit(uow, user_id, now)
            uow.proposals.add_batch(batch)
            uow.proposals.add_item(item)
            self._event(
                uow,
                user_id,
                batch_id,
                item.item_id,
                "created",
                {"kind": kind, "notes": len(requested), "tags": list(tags)},
                now,
            )
            uow.commit()
        return batch

    def create_update_batch(
        self,
        user_id: UserId,
        command: CreateUpdateProposalCommand,
    ) -> ProposalBatch:
        if not 1 <= len(command.items) <= MAX_BATCH_ITEMS:
            raise ProposalLimitExceeded(
                f"a rewrite batch must contain 1 to {MAX_BATCH_ITEMS} notes"
            )
        now = self._clock.now_utc()
        # Resolve the scope before opening the write unit of work: scope
        # resolution reads content through its own unit of work, and SQLite
        # `BEGIN IMMEDIATE` would deadlock against the held write lock.
        allowed = (
            set(self._scope_ids(user_id, command.selection))
            if command.selection is not None
            else None
        )
        with self._uow() as uow:
            existing = uow.proposals.get_batch_by_client_request(
                user_id,
                command.client_request_id,
            )
            if existing is not None:
                return existing
            self._check_rate_limit(uow, user_id, now)
            batch_id = uuid4()
            items: list[ProposalItem] = []
            all_ok = True
            for ordinal, rewrite in enumerate(command.items):
                if allowed is not None and rewrite.note_id not in allowed:
                    items.append(
                        self._invalid_update_item(
                            user_id,
                            batch_id,
                            ordinal,
                            rewrite,
                            "the note is outside the active selection",
                            now,
                        )
                    )
                    all_ok = False
                    continue
                note = uow.notes.get(user_id, rewrite.note_id)
                if note is None:
                    items.append(
                        self._invalid_update_item(
                            user_id,
                            batch_id,
                            ordinal,
                            rewrite,
                            "the note no longer exists",
                            now,
                        )
                    )
                    all_ok = False
                    continue
                note_type = uow.note_types.get_by_key(
                    user_id,
                    note.note_type_key,
                )
                if note_type is None:
                    items.append(
                        self._invalid_update_item(
                            user_id,
                            batch_id,
                            ordinal,
                            rewrite,
                            "the note type no longer exists",
                            now,
                        )
                    )
                    all_ok = False
                    continue
                known = {field.name for field in note_type.fields}
                unknown = sorted(set(rewrite.fields) - known)
                if unknown:
                    items.append(
                        self._invalid_update_item(
                            user_id,
                            batch_id,
                            ordinal,
                            rewrite,
                            f"unknown fields: {', '.join(unknown)}",
                            now,
                        )
                    )
                    all_ok = False
                    continue
                current_tags = tuple(
                    uow.tags.list_for_note(user_id, note.id)
                )
                merged = {**dict(note.fields), **dict(rewrite.fields)}
                try:
                    preview = self._content.preview_note_in_uow(
                        uow,
                        user_id,
                        CreateNoteCommand(
                            note_type_key=note.note_type_key,
                            deck_id=note.deck_id,
                            fields=merged,
                            tags=current_tags,
                        ),
                    )
                except ContentError as exc:
                    items.append(
                        self._invalid_update_item(
                            user_id,
                            batch_id,
                            ordinal,
                            rewrite,
                            str(exc),
                            now,
                        )
                    )
                    all_ok = False
                    continue
                if preview.content_hash == note.content_hash:
                    items.append(
                        self._invalid_update_item(
                            user_id,
                            batch_id,
                            ordinal,
                            rewrite,
                            "the rewritten fields are unchanged",
                            now,
                        )
                    )
                    all_ok = False
                    continue
                card_count = len(
                    uow.card_definitions.list_active_for_note(
                        user_id,
                        note.id,
                    )
                )
                items.append(
                    ProposalItem(
                        item_id=uuid4(),
                        batch_id=batch_id,
                        user_id=user_id,
                        ordinal=ordinal,
                        kind="update_fields",
                        status="pending",
                        payload={
                            "fields": dict(preview.fields),
                            "changed": dict(rewrite.fields),
                            "reason": rewrite.reason,
                        },
                        validation={
                            "ok": True,
                            "before_hash": note.content_hash,
                            "after_hash": preview.content_hash,
                            "card_count_before": card_count,
                            "card_count_after": preview.card_count,
                            "changed_fields": sorted(rewrite.fields),
                        },
                        before={"fields": dict(note.fields)},
                        result=None,
                        target_note_id=note.id,
                        target_deck_id=note.deck_id,
                        target_note_type_id=note_type.id,
                        label=_selection_preview(note.fields),
                        content_hash=note.content_hash,
                        created_at=now,
                        decided_at=None,
                    )
                )
            batch = ProposalBatch(
                batch_id=batch_id,
                user_id=user_id,
                client_request_id=command.client_request_id,
                kind="update_fields",
                status="pending" if all_ok else "needs_fix",
                title=command.title.strip()[:200]
                or f"Rewrite {len(command.items)} notes",
                source_provider=None,
                source_model=None,
                context_hash=None,
                created_at=now,
                decided_at=None,
                applied_at=None,
                error=None if all_ok else "One or more rewrites need attention.",
                items=tuple(items),
            )
            uow.proposals.add_batch(batch)
            for item in items:
                uow.proposals.add_item(item)
            self._event(
                uow,
                user_id,
                batch_id,
                None,
                "created",
                {"kind": "update_fields", "items": len(items)},
                now,
            )
            uow.commit()
            return batch

    def _invalid_update_item(
        self,
        user_id: UserId,
        batch_id: UUID,
        ordinal: int,
        rewrite: FieldRewrite,
        message: str,
        now: datetime,
    ) -> ProposalItem:
        return ProposalItem(
            item_id=uuid4(),
            batch_id=batch_id,
            user_id=user_id,
            ordinal=ordinal,
            kind="update_fields",
            status="invalid",
            payload={
                "fields": dict(rewrite.fields),
                "changed": dict(rewrite.fields),
                "reason": rewrite.reason,
            },
            validation={"ok": False, "error": message},
            before=None,
            result=None,
            target_note_id=rewrite.note_id,
            target_deck_id=None,
            target_note_type_id=None,
            label=rewrite.reason or "Rewrite draft",
            content_hash=None,
            created_at=now,
            decided_at=None,
        )

    # -- organization ------------------------------------------------------

    def create_deck_batch(
        self,
        user_id: UserId,
        command: CreateDeckProposalCommand,
    ) -> ProposalBatch:
        if not 1 <= len(command.decks) <= MAX_DECK_ITEMS:
            raise ProposalLimitExceeded(
                f"a deck proposal must contain 1 to {MAX_DECK_ITEMS} decks"
            )
        now = self._clock.now_utc()
        with self._uow() as uow:
            existing = uow.proposals.get_batch_by_client_request(
                user_id,
                command.client_request_id,
            )
            if existing is not None:
                return existing
            self._check_rate_limit(uow, user_id, now)
            order, plans = self._deck_plan(uow, user_id, command.decks)
            batch_id = uuid4()
            items: list[ProposalItem] = []
            all_ok = True
            for ordinal, key in enumerate(order):
                plan = plans[key]
                payload = {
                    "key": plan["key"],
                    "name": plan["name"],
                    "parent_key": plan["parent_key"],
                    "parent_id": (
                        str(plan["parent_id"])
                        if plan["parent_id"] is not None
                        else None
                    ),
                    "preset_id": (
                        str(plan["preset_id"])
                        if plan["preset_id"] is not None
                        else None
                    ),
                }
                error = plan.get("error")
                if error is not None:
                    all_ok = False
                items.append(
                    ProposalItem(
                        item_id=uuid4(),
                        batch_id=batch_id,
                        user_id=user_id,
                        ordinal=ordinal,
                        kind="create_deck",
                        status="invalid" if error else "pending",
                        payload=payload,
                        validation=(
                            {"ok": False, "error": error}
                            if error
                            else {
                                "ok": True,
                                "path": plan["path"],
                                "preset_name": plan["preset_name"],
                            }
                        ),
                        before=None,
                        result=None,
                        target_note_id=None,
                        target_deck_id=plan["parent_id"],
                        target_note_type_id=None,
                        label=plan["name"],
                        content_hash=None,
                        created_at=now,
                        decided_at=None,
                    )
                )
            batch = ProposalBatch(
                batch_id=batch_id,
                user_id=user_id,
                client_request_id=command.client_request_id,
                kind="create_deck",
                status="pending" if all_ok else "needs_fix",
                title=command.title.strip()[:200]
                or f"Create {len(command.decks)} decks",
                source_provider=None,
                source_model=None,
                context_hash=None,
                created_at=now,
                decided_at=None,
                applied_at=None,
                error=None if all_ok else "One or more decks need attention.",
                items=tuple(items),
            )
            uow.proposals.add_batch(batch)
            for item in items:
                uow.proposals.add_item(item)
            self._event(
                uow,
                user_id,
                batch_id,
                None,
                "created",
                {"kind": "create_deck", "decks": len(items)},
                now,
            )
            uow.commit()
            return batch

    def create_move_batch(
        self,
        user_id: UserId,
        command: CreateMovesProposalCommand,
    ) -> ProposalBatch:
        # Scope resolution reads content through its own unit of work, so it
        # must finish before this write transaction starts (SQLite locks).
        if command.note_ids:
            requested = tuple(dict.fromkeys(command.note_ids))
        elif command.query.strip():
            requested = self._content.note_ids_for_query(
                user_id,
                command.query,
            )
        elif command.selection is not None:
            requested = self._scope_ids(user_id, command.selection)
        else:
            raise SelectionEmpty(
                "provide note_ids, query, or an active selection"
            )
        if command.selection is not None:
            allowed = set(self._scope_ids(user_id, command.selection))
            requested = tuple(
                note_id for note_id in requested if note_id in allowed
            )
        requested = tuple(dict.fromkeys(requested))
        if not requested:
            raise SelectionEmpty("the requested notes are outside the selection")
        if len(requested) > MAX_MOVE_NOTES:
            raise ProposalLimitExceeded(
                f"a move proposal may cover at most {MAX_MOVE_NOTES} notes; "
                "narrow the selection"
            )

        now = self._clock.now_utc()
        with self._uow() as uow:
            existing = uow.proposals.get_batch_by_client_request(
                user_id,
                command.client_request_id,
            )
            if existing is not None:
                return existing
            self._check_rate_limit(uow, user_id, now)
            deck = uow.decks.get(user_id, command.deck_id)
            if deck is None or deck.deleted_at is not None:
                raise InvalidNote("the destination deck no longer exists")
            preset = uow.presets.get(user_id, PresetId(deck.preset_id))
            if preset is None:
                raise InvalidNote("the destination deck has no preset")
            paths = _deck_path_map(tuple(uow.decks.list_for_user(user_id)))
            sample: list[dict[str, Any]] = []
            missing: list[UUID] = []
            for note_id in requested:
                note = uow.notes.get(user_id, note_id)
                if note is None or note.deleted_at is not None:
                    missing.append(note_id)
                    continue
                if len(sample) < 20:
                    sample.append(
                        {
                            "note_id": str(note.id),
                            "preview": _selection_preview(note.fields),
                            "deck_path": paths.get(note.deck_id, ""),
                        }
                    )
            if missing:
                raise SelectionEmpty(f"{len(missing)} notes no longer exist")

            batch_id = uuid4()
            item = ProposalItem(
                item_id=uuid4(),
                batch_id=batch_id,
                user_id=user_id,
                ordinal=0,
                kind="move_notes",
                status="pending",
                payload={
                    "deck_id": str(deck.id),
                    "note_ids": [str(note_id) for note_id in requested],
                    "query": command.query,
                },
                validation={
                    "ok": True,
                    "note_count": len(requested),
                    "destination_path": paths.get(deck.id, deck.name),
                    "destination_preset": preset.name,
                    "preset_applies": True,
                    "sample": sample,
                },
                before=None,
                result=None,
                target_note_id=None,
                target_deck_id=deck.id,
                target_note_type_id=None,
                label=paths.get(deck.id, deck.name),
                content_hash=None,
                created_at=now,
                decided_at=None,
            )
            batch = ProposalBatch(
                batch_id=batch_id,
                user_id=user_id,
                client_request_id=command.client_request_id,
                kind="move_notes",
                status="pending",
                title=command.title.strip()[:200]
                or f"Move {len(requested)} notes",
                source_provider=None,
                source_model=None,
                context_hash=None,
                created_at=now,
                decided_at=None,
                applied_at=None,
                error=None,
                items=(item,),
            )
            uow.proposals.add_batch(batch)
            uow.proposals.add_item(item)
            self._event(
                uow,
                user_id,
                batch_id,
                item.item_id,
                "created",
                {"kind": "move_notes", "notes": len(requested)},
                now,
            )
            uow.commit()
            return batch

    def _deck_plan(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        decks: Sequence[NewDeck],
    ) -> tuple[list[str], dict[str, dict[str, Any]]]:
        """Resolve a proposed tree against the live decks and presets.

        Returns the creation order (parents first) and one plan per key.
        Structural mistakes (duplicate keys, unknown parents, cycles) raise
        ``InvalidNote``; per-deck problems are stored on the plan as ``error``
        so the Inbox can show them item by item.
        """
        by_key: dict[str, NewDeck] = {}
        for deck in decks:
            key = deck.key.strip()
            if key == "":
                raise InvalidNote("each proposed deck needs a key")
            if key in by_key:
                raise InvalidNote("proposed deck keys must be unique")
            if deck.parent_key and deck.parent_id is not None:
                raise InvalidNote(
                    "a proposed deck may name a parent key or a parent id, "
                    "not both"
                )
            by_key[key] = deck
        unknown = sorted(
            {
                (deck.parent_key or "").strip()
                for deck in decks
                if (deck.parent_key or "").strip()
                and (deck.parent_key or "").strip() not in by_key
            }
        )
        if unknown:
            raise InvalidNote(f"unknown parent deck keys: {', '.join(unknown)}")

        state: dict[str, int] = {}
        order: list[str] = []

        def visit(key: str) -> None:
            current = state.get(key, 0)
            if current == 1:
                raise InvalidNote("the proposed deck tree contains a cycle")
            if current == 2:
                return
            state[key] = 1
            parent_key = (by_key[key].parent_key or "").strip()
            if parent_key:
                visit(parent_key)
            state[key] = 2
            order.append(key)

        for key in by_key:
            visit(key)

        live = tuple(
            deck
            for deck in uow.decks.list_for_user(user_id)
            if deck.deleted_at is None
        )
        by_id = {deck.id: deck for deck in live}
        paths = _deck_path_map(live)
        presets = {
            UUID(str(preset.id)): preset
            for preset in uow.presets.list_for_user(user_id)
        }
        taken: set[tuple[tuple[str, object], str]] = {
            (
                ("root", None)
                if deck.parent_id is None
                else ("id", deck.parent_id),
                deck.name.strip().lower(),
            )
            for deck in live
        }
        plans: dict[str, dict[str, Any]] = {}
        for key in order:
            deck = by_key[key]
            name = deck.name.strip()
            parent_key = (deck.parent_key or "").strip() or None
            plan: dict[str, Any] = {
                "key": key,
                "name": name,
                "parent_key": parent_key,
                "parent_id": deck.parent_id,
                "preset_id": None,
                "path": "",
                "preset_name": None,
            }
            if name == "":
                plan["error"] = "the deck needs a name"
                plans[key] = plan
                continue
            if deck.parent_id is not None:
                parent = by_id.get(deck.parent_id)
                if parent is None:
                    plan["error"] = "the parent deck no longer exists"
                    plans[key] = plan
                    continue
                token: tuple[str, object] = ("id", parent.id)
                parent_path = paths.get(parent.id, parent.name)
                inherited_preset = parent.preset_id
            elif parent_key is not None:
                parent_plan = plans.get(parent_key)
                if parent_plan is None or "error" in parent_plan:
                    plan["error"] = "the parent deck in this proposal is invalid"
                    plans[key] = plan
                    continue
                token = ("key", parent_key)
                parent_path = parent_plan["path"]
                inherited_preset = parent_plan["preset_id"]
            else:
                token = ("root", None)
                parent_path = ""
                inherited_preset = None
            pair = (token, name.lower())
            if pair in taken:
                plan["error"] = "a sibling deck already has this name"
                plans[key] = plan
                continue
            taken.add(pair)
            preset_id = (
                deck.preset_id
                if deck.preset_id is not None
                else inherited_preset
            )
            if preset_id is None:
                plan["error"] = "choose a preset for this deck"
                plans[key] = plan
                continue
            preset = presets.get(preset_id)
            if preset is None:
                plan["error"] = "the preset no longer exists"
                plans[key] = plan
                continue
            plan["preset_id"] = preset_id
            plan["preset_name"] = preset.name
            plan["path"] = (
                f"{parent_path}::{name}" if parent_path else name
            )
            plans[key] = plan
        return order, plans

    def _deck_from_payload(self, payload: Mapping[str, Any]) -> NewDeck:
        try:
            parent_id = payload.get("parent_id")
            preset_id = payload.get("preset_id")
            return NewDeck(
                key=str(payload["key"]),
                name=str(payload["name"]),
                parent_key=(
                    str(payload["parent_key"])
                    if payload.get("parent_key")
                    else None
                ),
                parent_id=UUID(str(parent_id)) if parent_id else None,
                preset_id=UUID(str(preset_id)) if preset_id else None,
            )
        except (KeyError, TypeError, ValueError) as exc:
            raise ProposalConflict("the stored deck proposal is malformed") from exc

    # -- decisions ---------------------------------------------------------

    def approve_batch(self, user_id: UserId, batch_id: UUID) -> ProposalBatch:
        with self._uow() as uow:
            batch = self._require(uow, user_id, batch_id)
            if batch.status == "applied":
                return batch
            if batch.status != "pending":
                raise ProposalConflict(
                    f"batch is {batch.status} and cannot be approved"
                )
            now = self._clock.now_utc()
            if batch.kind in TAG_KINDS:
                return self._approve_tag_batch(uow, user_id, batch, now)
            if batch.kind == "update_fields":
                return self._approve_update_batch(uow, user_id, batch, now)
            if batch.kind == "create_deck":
                return self._approve_deck_batch(uow, user_id, batch, now)
            if batch.kind == "move_notes":
                return self._approve_move_batch(uow, user_id, batch, now)
            commands: list[CreateNoteCommand] = []
            targets: list[ProposalItem] = []
            skipped: list[tuple[ProposalItem, UUID, str]] = []
            seen_hashes: dict[str, UUID] = {}

            for item in batch.items:
                command = self._command(item)
                try:
                    preview = self._content.preview_note_in_uow(
                        uow,
                        user_id,
                        command,
                    )
                except ContentError as exc:
                    self._fail_batch(
                        uow,
                        user_id,
                        batch,
                        item,
                        str(exc),
                        now,
                    )
                    raise ProposalConflict(
                        "a draft is no longer valid; create a new proposal"
                    ) from exc
                if preview.duplicate_note_id is not None:
                    skipped.append(
                        (item, preview.duplicate_note_id, "duplicate")
                    )
                    continue
                previous = seen_hashes.get(preview.content_hash)
                if previous is not None:
                    skipped.append((item, previous, "duplicate_in_batch"))
                    continue
                seen_hashes[preview.content_hash] = item.item_id
                commands.append(
                    self._command(
                        item,
                        guid=str(
                            uuid5(
                                PROPOSAL_GUID_NAMESPACE,
                                str(item.item_id),
                            )
                        ),
                    )
                )
                targets.append(item)

            note_ids = (
                self._content.create_notes_in_uow(uow, user_id, commands)
                if commands
                else ()
            )
            for item, note_id in zip(targets, note_ids, strict=True):
                saved = replace(
                    item,
                    status="applied",
                    target_note_id=note_id,
                    result={"note_id": str(note_id)},
                    decided_at=now,
                )
                uow.proposals.save_item(user_id, saved)
            for item, note_id, reason in skipped:
                saved = replace(
                    item,
                    status="skipped",
                    target_note_id=note_id,
                    result={"reason": reason, "note_id": str(note_id)},
                    decided_at=now,
                )
                uow.proposals.save_item(user_id, saved)

            applied = replace(
                batch,
                status="applied",
                decided_at=now,
                applied_at=now,
                error=None,
            )
            uow.proposals.save_batch(user_id, applied)
            self._event(
                uow,
                user_id,
                batch_id,
                None,
                "applied",
                {"created": len(note_ids), "skipped": len(skipped)},
                now,
            )
            uow.commit()
            return self.get_batch(user_id, batch_id)

    def reject_batch(self, user_id: UserId, batch_id: UUID) -> ProposalBatch:
        with self._uow() as uow:
            batch = self._require(uow, user_id, batch_id)
            if batch.status == "applied":
                raise ProposalConflict("an applied batch cannot be rejected")
            if batch.status in ("rejected", "undone"):
                return batch
            now = self._clock.now_utc()
            for item in batch.items:
                if item.status in ("pending", "invalid"):
                    uow.proposals.save_item(
                        user_id,
                        replace(item, status="rejected", decided_at=now),
                    )
            rejected = replace(
                batch,
                status="rejected",
                decided_at=now,
                error=None,
            )
            uow.proposals.save_batch(user_id, rejected)
            self._event(uow, user_id, batch_id, None, "rejected", None, now)
            uow.commit()
            return self.get_batch(user_id, batch_id)

    def undo_batch(self, user_id: UserId, batch_id: UUID) -> ProposalBatch:
        with self._uow() as uow:
            batch = self._require(uow, user_id, batch_id)
            if batch.status != "applied":
                raise ProposalConflict("only an applied batch can be undone")
            now = self._clock.now_utc()
            if batch.kind in TAG_KINDS:
                return self._undo_tag_batch(uow, user_id, batch, now)
            if batch.kind == "update_fields":
                return self._undo_update_batch(uow, user_id, batch, now)
            if batch.kind == "create_deck":
                return self._undo_deck_batch(uow, user_id, batch, now)
            if batch.kind == "move_notes":
                return self._undo_move_batch(uow, user_id, batch, now)
            for item in batch.items:
                if item.status != "applied" or item.target_note_id is None:
                    continue
                note = uow.notes.get(user_id, item.target_note_id)
                if note is not None and note.deleted_at is None:
                    if (
                        item.content_hash is not None
                        and note.content_hash != item.content_hash
                    ):
                        raise ProposalConflict(
                            "a note changed after approval; undo was not applied"
                        )
                    self._content.delete_note_in_uow(
                        uow,
                        user_id,
                        item.target_note_id,
                        now=now,
                        reason=UNDO,
                    )
                uow.proposals.save_item(
                    user_id,
                    replace(item, status="undone", decided_at=now),
                )
            undone = replace(batch, status="undone", decided_at=now)
            uow.proposals.save_batch(user_id, undone)
            self._event(uow, user_id, batch_id, None, "undone", None, now)
            uow.commit()
            return self.get_batch(user_id, batch_id)

    def _approve_update_batch(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch: ProposalBatch,
        now: datetime,
    ) -> ProposalBatch:
        pending = [item for item in batch.items if item.status == "pending"]
        if not pending:
            raise ProposalConflict("the rewrite batch has no pending items")
        # Validate every target before writing anything, so a stale note can
        # never leave a partially applied batch.
        failures: list[tuple[ProposalItem, str]] = []
        for item in pending:
            if item.target_note_id is None or item.content_hash is None:
                failures.append((item, "the rewrite is malformed"))
                continue
            note = uow.notes.get(user_id, item.target_note_id)
            if note is None:
                failures.append((item, "the note no longer exists"))
                continue
            if note.content_hash != item.content_hash:
                failures.append(
                    (item, "the note changed after the proposal was created")
                )
                continue
            fields = item.payload.get("fields")
            if not isinstance(fields, Mapping):
                failures.append((item, "the rewrite fields are malformed"))
                continue
            try:
                self._content.preview_note_in_uow(
                    uow,
                    user_id,
                    CreateNoteCommand(
                        note_type_key=note.note_type_key,
                        deck_id=note.deck_id,
                        fields={str(key): str(value) for key, value in fields.items()},
                        tags=tuple(uow.tags.list_for_note(user_id, note.id)),
                    ),
                )
            except ContentError as exc:
                failures.append((item, str(exc)))
        if failures:
            for item, message in failures:
                uow.proposals.save_item(
                    user_id,
                    replace(
                        item,
                        status="invalid",
                        validation={"ok": False, "error": message},
                        decided_at=now,
                    ),
                )
            failed = replace(
                batch,
                status="needs_fix",
                decided_at=now,
                error="One or more rewrites are no longer valid.",
            )
            uow.proposals.save_batch(user_id, failed)
            self._event(
                uow,
                user_id,
                batch.batch_id,
                None,
                "failed",
                {"failures": len(failures)},
                now,
            )
            uow.commit()
            raise ProposalConflict(
                "a rewrite target changed; create a new proposal"
            )
        for item in pending:
            assert item.target_note_id is not None
            assert item.content_hash is not None
            fields = item.payload["fields"]
            try:
                changed, after_hash = self._content.update_fields_in_uow(
                    uow,
                    user_id,
                    item.target_note_id,
                    fields={
                        str(key): str(value) for key, value in fields.items()
                    },
                    expected_hash=item.content_hash,
                )
            except ContentError as exc:
                raise ProposalConflict(
                    "a note changed while applying the batch; nothing was written"
                ) from exc
            uow.proposals.save_item(
                user_id,
                replace(
                    item,
                    status="applied",
                    result={"content_hash": after_hash, "changed": changed},
                    decided_at=now,
                ),
            )
        applied = replace(
            batch,
            status="applied",
            decided_at=now,
            applied_at=now,
            error=None,
        )
        uow.proposals.save_batch(user_id, applied)
        self._event(
            uow,
            user_id,
            batch.batch_id,
            None,
            "applied",
            {"notes": len(pending)},
            now,
        )
        uow.commit()
        return self.get_batch(user_id, batch.batch_id)

    def _undo_update_batch(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch: ProposalBatch,
        now: datetime,
    ) -> ProposalBatch:
        applied = [item for item in batch.items if item.status == "applied"]
        for item in applied:
            if item.target_note_id is None:
                continue
            before_fields = (item.before or {}).get("fields")
            expected = (item.result or {}).get("content_hash")
            if not isinstance(before_fields, Mapping) or not isinstance(
                expected, str
            ):
                raise ProposalConflict("the stored rewrite is malformed")
            try:
                self._content.update_fields_in_uow(
                    uow,
                    user_id,
                    item.target_note_id,
                    fields={
                        str(key): str(value)
                        for key, value in before_fields.items()
                    },
                    expected_hash=expected,
                )
            except ContentError as exc:
                raise ProposalConflict(
                    "a note changed after approval; undo was not applied"
                ) from exc
            uow.proposals.save_item(
                user_id,
                replace(item, status="undone", decided_at=now),
            )
        undone = replace(batch, status="undone", decided_at=now)
        uow.proposals.save_batch(user_id, undone)
        self._event(
            uow,
            user_id,
            batch.batch_id,
            None,
            "undone",
            {"notes": len(applied)},
            now,
        )
        uow.commit()
        return self.get_batch(user_id, batch.batch_id)

    def _approve_deck_batch(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch: ProposalBatch,
        now: datetime,
    ) -> ProposalBatch:
        pending = [item for item in batch.items if item.status == "pending"]
        if not pending:
            raise ProposalConflict("the deck batch has no pending items")
        decks = tuple(
            self._deck_from_payload(item.payload) for item in batch.items
        )
        _order, plans = self._deck_plan(uow, user_id, decks)
        failures: list[tuple[ProposalItem, str]] = []
        for item in batch.items:
            plan = plans.get(str(item.payload.get("key")))
            if plan is None:
                failures.append((item, "the proposed deck is malformed"))
            elif "error" in plan:
                failures.append((item, str(plan["error"])))
        if failures:
            for item, message in failures:
                uow.proposals.save_item(
                    user_id,
                    replace(
                        item,
                        status="invalid",
                        validation={"ok": False, "error": message},
                        decided_at=now,
                    ),
                )
            failed = replace(
                batch,
                status="needs_fix",
                decided_at=now,
                error="One or more decks are no longer valid.",
            )
            uow.proposals.save_batch(user_id, failed)
            self._event(
                uow,
                user_id,
                batch.batch_id,
                None,
                "failed",
                {"failures": len(failures)},
                now,
            )
            uow.commit()
            raise ProposalConflict(
                "a proposed deck is no longer valid; create a new proposal"
            )
        created: dict[str, UUID] = {}
        for item in sorted(pending, key=lambda row: row.ordinal):
            key = str(item.payload["key"])
            plan = plans[key]
            parent_id = plan["parent_id"]
            if parent_id is None and plan["parent_key"] is not None:
                parent_id = created.get(str(plan["parent_key"]))
            try:
                deck = self._content.create_deck_in_uow(
                    uow,
                    user_id,
                    name=str(plan["name"]),
                    preset_id=plan["preset_id"],
                    parent_id=parent_id,
                )
            except ContentError as exc:
                raise ProposalConflict(
                    "a proposed deck is no longer valid; nothing was written"
                ) from exc
            created[key] = deck.id
            uow.proposals.save_item(
                user_id,
                replace(
                    item,
                    status="applied",
                    target_deck_id=deck.id,
                    result={
                        "deck_id": str(deck.id),
                        "path": plan["path"],
                    },
                    decided_at=now,
                ),
            )
        applied = replace(
            batch,
            status="applied",
            decided_at=now,
            applied_at=now,
            error=None,
        )
        uow.proposals.save_batch(user_id, applied)
        self._event(
            uow,
            user_id,
            batch.batch_id,
            None,
            "applied",
            {"decks": len(created)},
            now,
        )
        uow.commit()
        return self.get_batch(user_id, batch.batch_id)

    def _undo_deck_batch(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch: ProposalBatch,
        now: datetime,
    ) -> ProposalBatch:
        applied = sorted(
            (item for item in batch.items if item.status == "applied"),
            key=lambda row: row.ordinal,
            reverse=True,
        )
        for item in applied:
            deck_id = item.target_deck_id
            stored = (item.result or {}).get("deck_id")
            if deck_id is None and isinstance(stored, str):
                try:
                    deck_id = UUID(stored)
                except ValueError as exc:
                    raise ProposalConflict(
                        "the stored deck proposal is malformed"
                    ) from exc
            if deck_id is None:
                raise ProposalConflict("the stored deck proposal is malformed")
            try:
                self._content.delete_deck_in_uow(
                    uow,
                    user_id,
                    deck_id,
                )
            except ContentError as exc:
                raise ProposalConflict(
                    "a created deck now has notes or subdecks; undo was not "
                    "applied"
                ) from exc
            uow.proposals.save_item(
                user_id,
                replace(item, status="undone", decided_at=now),
            )
        undone = replace(batch, status="undone", decided_at=now)
        uow.proposals.save_batch(user_id, undone)
        self._event(
            uow,
            user_id,
            batch.batch_id,
            None,
            "undone",
            {"decks": len(applied)},
            now,
        )
        uow.commit()
        return self.get_batch(user_id, batch.batch_id)

    def _approve_move_batch(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch: ProposalBatch,
        now: datetime,
    ) -> ProposalBatch:
        if len(batch.items) != 1:
            raise ProposalConflict("the move batch is malformed")
        item = batch.items[0]
        payload = item.payload
        try:
            deck_id = UUID(str(payload["deck_id"]))
            note_ids = tuple(
                UUID(str(value)) for value in payload.get("note_ids", [])
            )
        except (KeyError, TypeError, ValueError) as exc:
            raise ProposalConflict(
                "the stored move proposal is malformed"
            ) from exc
        deck = uow.decks.get(user_id, deck_id)
        if deck is None or deck.deleted_at is not None:
            self._fail_batch(
                uow,
                user_id,
                batch,
                item,
                "the destination deck no longer exists",
                now,
            )
            raise ProposalConflict("the destination deck no longer exists")
        try:
            changes = self._content.move_notes_in_uow(
                uow,
                user_id,
                note_ids,
                deck_id,
            )
        except ContentError as exc:
            self._fail_batch(uow, user_id, batch, item, str(exc), now)
            raise ProposalConflict(
                "a note is no longer valid; create a new move proposal"
            ) from exc
        saved = replace(
            item,
            status="applied",
            before={
                "notes": {
                    str(note_id): str(previous)
                    for note_id, previous in changes
                }
            },
            result={
                "moved": len(changes),
                "deck_id": str(deck_id),
                "after": {
                    str(note_id): str(deck_id)
                    for note_id, _previous in changes
                },
            },
            decided_at=now,
        )
        uow.proposals.save_item(user_id, saved)
        applied = replace(
            batch,
            status="applied",
            decided_at=now,
            applied_at=now,
            error=None,
        )
        uow.proposals.save_batch(user_id, applied)
        self._event(
            uow,
            user_id,
            batch.batch_id,
            item.item_id,
            "applied",
            {"notes": len(changes)},
            now,
        )
        uow.commit()
        return self.get_batch(user_id, batch.batch_id)

    def _undo_move_batch(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch: ProposalBatch,
        now: datetime,
    ) -> ProposalBatch:
        item = batch.items[0]
        before = (item.before or {}).get("notes")
        after = (item.result or {}).get("after")
        if not isinstance(before, Mapping) or not isinstance(after, Mapping):
            raise ProposalConflict("the stored move is malformed")
        try:
            previous = {
                UUID(str(note_id)): UUID(str(deck_id))
                for note_id, deck_id in before.items()
            }
            expected = {
                UUID(str(note_id)): UUID(str(deck_id))
                for note_id, deck_id in after.items()
            }
        except ValueError as exc:
            raise ProposalConflict("the stored move is malformed") from exc
        for note_id, deck_id in expected.items():
            note = uow.notes.get(user_id, note_id)
            if note is None or note.deck_id != deck_id:
                raise ProposalConflict(
                    "a note moved after approval; undo was not applied"
                )
        groups: dict[UUID, list[UUID]] = {}
        for note_id, deck_id in previous.items():
            groups.setdefault(deck_id, []).append(note_id)
        restored = 0
        for deck_id, note_ids in groups.items():
            try:
                restored += len(
                    self._content.move_notes_in_uow(
                        uow,
                        user_id,
                        note_ids,
                        deck_id,
                    )
                )
            except ContentError as exc:
                raise ProposalConflict(
                    "the previous deck no longer exists; undo was not applied"
                ) from exc
        uow.proposals.save_item(
            user_id,
            replace(
                item,
                status="undone",
                result={"restored": restored},
                decided_at=now,
            ),
        )
        undone = replace(batch, status="undone", decided_at=now)
        uow.proposals.save_batch(user_id, undone)
        self._event(
            uow,
            user_id,
            batch.batch_id,
            item.item_id,
            "undone",
            {"restored": restored},
            now,
        )
        uow.commit()
        return self.get_batch(user_id, batch.batch_id)

    def _approve_tag_batch(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch: ProposalBatch,
        now: datetime,
    ) -> ProposalBatch:
        if len(batch.items) != 1:
            raise ProposalConflict("the tag batch is malformed")
        item = batch.items[0]
        payload = item.payload
        try:
            note_ids = tuple(
                UUID(str(value)) for value in payload.get("note_ids", [])
            )
            mode = str(payload["mode"])
            tags = tuple(str(tag) for tag in payload.get("tags", []))
        except (KeyError, TypeError, ValueError) as exc:
            raise ProposalConflict(
                "the stored tag proposal is malformed"
            ) from exc
        try:
            changed, before, after = self._content.apply_tag_changes_in_uow(
                uow,
                user_id,
                mode=mode,
                tags=tags,
                note_ids=note_ids,
                now=now,
            )
        except ContentError as exc:
            self._fail_batch(uow, user_id, batch, item, str(exc), now)
            raise ProposalConflict(
                "a note is no longer valid; create a new tag proposal"
            ) from exc
        saved = replace(
            item,
            status="applied",
            before={
                "tags": {
                    str(note_id): list(values)
                    for note_id, values in before.items()
                },
                "after": {
                    str(note_id): list(values)
                    for note_id, values in after.items()
                },
            },
            result={"note_count": len(note_ids), "changed": changed},
            decided_at=now,
        )
        uow.proposals.save_item(user_id, saved)
        applied = replace(
            batch,
            status="applied",
            decided_at=now,
            applied_at=now,
            error=None,
        )
        uow.proposals.save_batch(user_id, applied)
        self._event(
            uow,
            user_id,
            batch.batch_id,
            item.item_id,
            "applied",
            {"notes": len(note_ids), "changed": changed},
            now,
        )
        uow.commit()
        return self.get_batch(user_id, batch.batch_id)

    def _undo_tag_batch(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch: ProposalBatch,
        now: datetime,
    ) -> ProposalBatch:
        item = batch.items[0]
        before = item.before or {}
        before_tags = before.get("tags", {})
        after_tags = before.get("after", {})
        try:
            restored = self._content.restore_tags_in_uow(
                uow,
                user_id,
                before={
                    UUID(str(note_id)): tuple(values)
                    for note_id, values in before_tags.items()
                },
                expected_after={
                    UUID(str(note_id)): tuple(values)
                    for note_id, values in after_tags.items()
                },
                now=now,
            )
        except ContentError as exc:
            raise ProposalConflict(str(exc)) from exc
        uow.proposals.save_item(
            user_id,
            replace(
                item,
                status="undone",
                result={"restored": restored},
                decided_at=now,
            ),
        )
        undone = replace(batch, status="undone", decided_at=now)
        uow.proposals.save_batch(user_id, undone)
        self._event(
            uow,
            user_id,
            batch.batch_id,
            item.item_id,
            "undone",
            {"restored": restored},
            now,
        )
        uow.commit()
        return self.get_batch(user_id, batch.batch_id)

    # -- helpers -----------------------------------------------------------

    def _require(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch_id: UUID,
    ) -> ProposalBatch:
        batch = uow.proposals.get_batch(user_id, batch_id)
        if batch is None:
            raise ProposalNotFound(batch_id)
        return batch

    def _fail_batch(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch: ProposalBatch,
        item: ProposalItem,
        message: str,
        now: datetime,
    ) -> None:
        uow.proposals.save_item(
            user_id,
            replace(
                item,
                status="invalid",
                validation={"ok": False, "error": message},
                decided_at=now,
            ),
        )
        failed = replace(
            batch,
            status="needs_fix",
            decided_at=now,
            error="A draft is no longer valid.",
        )
        uow.proposals.save_batch(user_id, failed)
        self._event(
            uow,
            user_id,
            batch.batch_id,
            item.item_id,
            "failed",
            {"error": message},
            now,
        )
        uow.commit()

    def _command(
        self,
        item: ProposalItem,
        *,
        guid: str | None = None,
    ) -> CreateNoteCommand:
        payload: Mapping[str, Any] = item.payload
        try:
            deck_id = UUID(str(payload["deck_id"]))
            note_type_key = str(payload["note_type"])
            fields = dict(payload.get("fields") or {})
            tags = tuple(str(tag) for tag in payload.get("tags") or ())
            importance = validate_tier(
                payload.get("importance_tier", payload.get("priority", "c"))
            )
            retention = payload.get("retention_override")
        except (KeyError, TypeError, ValueError) as exc:
            raise ProposalConflict("the stored draft is malformed") from exc
        return CreateNoteCommand(
            note_type_key=note_type_key,
            deck_id=deck_id,
            fields=fields,
            tags=tags,
            importance_tier=importance,
            retention_override=(
                float(retention) if retention is not None else None
            ),
            guid=guid,
        )

    def _check_rate_limit(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        now: datetime,
    ) -> None:
        since = now - timedelta(hours=1)
        recent = uow.proposals.list_batches(
            user_id,
            limit=MAX_BATCHES_PER_HOUR,
        )
        if (
            sum(1 for batch in recent if batch.created_at >= since)
            >= MAX_BATCHES_PER_HOUR
        ):
            raise ProposalRateLimited(MAX_BATCHES_PER_HOUR)

    def _event(
        self,
        uow: AssistantUnitOfWork,
        user_id: UserId,
        batch_id: UUID,
        item_id: UUID | None,
        event: str,
        detail: Mapping[str, Any] | None,
        now: datetime,
    ) -> None:
        uow.proposals.add_event(
            ProposalEvent(
                event_id=uuid4(),
                user_id=user_id,
                batch_id=batch_id,
                item_id=item_id,
                event=event,
                detail=detail,
                created_at=now,
            )
        )
