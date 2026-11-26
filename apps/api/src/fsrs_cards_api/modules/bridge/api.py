"""External assistant bridge: read and propose only.

This router is authenticated exclusively by scoped automation tokens. It exposes
no approval, rejection, undo, delete, settings, scheduling, or token-management
endpoint.
"""

from __future__ import annotations

from collections.abc import Mapping

from fastapi import APIRouter, status

from fsrs_cards_api.modules.assistant.api import batch_out
from fsrs_cards_api.modules.assistant.models import (
    CreateDeckProposalCommand,
    CreateMovesProposalCommand,
    CreateNoteProposal,
    CreateProposalBatchCommand,
    CreateTagProposalCommand,
    CreateUpdateProposalCommand,
    FieldRewrite,
    NewDeck,
    SelectionScope,
)
from fsrs_cards_api.modules.assistant.schemas import (
    CreateProposalBatchSchema,
    CreateTagProposalSchema,
    CreateUpdateProposalSchema,
    InboxDeckOut,
    InboxSummaryOut,
    ProposalBatchOut,
    SelectionNoteOut,
    SelectionPageOut,
    SelectionRequestSchema,
)
from fsrs_cards_api.modules.bridge.schemas import (
    BridgeCardOut,
    BridgeCardRefOut,
    BridgeDeckOut,
    BridgeDeckProposalSchema,
    BridgeFieldOut,
    BridgeFindRelatedOut,
    BridgeFindRelatedSchema,
    BridgeMoveProposalSchema,
    BridgeNoteOut,
    BridgeNoteSchema,
    BridgeNoteTypeOut,
    BridgeNoteTypeSchema,
    BridgePresetOut,
    BridgeSearchOut,
    BridgeSearchSchema,
    BridgeTagOut,
    BridgeTemplateOut,
)
from fsrs_cards_api.modules.content.errors import NoteTypeNotFound
from fsrs_cards_api.modules.content.importance import validate_tier
from fsrs_cards_api.modules.content.models import NoteType
from fsrs_cards_api.modules.retrieval.schemas import RetrievalHitOut
from fsrs_cards_api.shared.bridge_dependencies import (
    BridgeProposeDep,
    BridgeReadDep,
)
from fsrs_cards_api.shared.dependencies import ContextDep

router = APIRouter(prefix="/v1/bridge", tags=["bridge"])

_FIELD_CAP = 4_000


def _field_map(fields: Mapping[str, str]) -> dict[str, str]:
    return {
        name: value[:_FIELD_CAP] for name, value in fields.items()
    }


@router.get("/decks", response_model=list[BridgeDeckOut])
def list_decks(
    principal: BridgeReadDep,
    context: ContextDep,
) -> list[BridgeDeckOut]:
    return [
        BridgeDeckOut(
            deck_id=deck.id,
            name=deck.name,
            parent_id=deck.parent_id,
            position=deck.position,
        )
        for deck in context.content_service.list_decks(principal.user_id)
    ]


@router.get("/tags", response_model=list[BridgeTagOut])
def list_tags(
    principal: BridgeReadDep,
    context: ContextDep,
) -> list[BridgeTagOut]:
    return [
        BridgeTagOut(name=tag.name, note_count=tag.note_count)
        for tag in context.content_service.list_tags(principal.user_id)
    ]


@router.get("/presets", response_model=list[BridgePresetOut])
def list_presets(
    principal: BridgeReadDep,
    context: ContextDep,
) -> list[BridgePresetOut]:
    return [
        BridgePresetOut(preset_id=preset.id, name=preset.name)
        for preset in context.content_service.list_presets(principal.user_id)
    ]


@router.get("/note-types", response_model=list[BridgeNoteTypeOut])
def list_note_types(
    principal: BridgeReadDep,
    context: ContextDep,
) -> list[BridgeNoteTypeOut]:
    return [
        _note_type_out(note_type)
        for note_type in context.content_service.list_note_types(
            principal.user_id
        )
    ]


@router.post("/note-type", response_model=BridgeNoteTypeOut)
def get_note_type(
    body: BridgeNoteTypeSchema,
    principal: BridgeReadDep,
    context: ContextDep,
) -> BridgeNoteTypeOut:
    needle = body.note_type.strip().lower()
    for note_type in context.content_service.list_note_types(principal.user_id):
        if needle in {
            note_type.key.lower(),
            note_type.name.lower(),
            str(note_type.id).lower(),
        }:
            return _note_type_out(note_type)
    raise NoteTypeNotFound(body.note_type)


@router.post("/search-cards", response_model=BridgeSearchOut)
def search_cards(
    body: BridgeSearchSchema,
    principal: BridgeReadDep,
    context: ContextDep,
) -> BridgeSearchOut:
    page = context.content_service.browse_cards(
        principal.user_id,
        query=body.query,
        sort="sort_field",
        direction="asc",
        limit=body.limit,
        offset=0,
    )
    return BridgeSearchOut(
        total=page.total,
        limit=page.limit,
        offset=page.offset,
        items=[
            BridgeCardOut(
                card_id=row.card_id,
                note_id=row.note_id,
                deck_id=row.deck_id,
                deck_path=row.deck_path,
                note_type=row.note_type,
                template_name=row.template_name,
                fields=_field_map(row.fields),
                field_names=list(row.field_names),
                tags=list(row.tags),
                sort_field=row.sort_field,
            )
            for row in page.items
        ],
    )


@router.post("/get-note", response_model=BridgeNoteOut)
def get_note(
    body: BridgeNoteSchema,
    principal: BridgeReadDep,
    context: ContextDep,
) -> BridgeNoteOut:
    view = context.content_service.get_note(principal.user_id, body.note_id)
    note = view.note
    return BridgeNoteOut(
        note_id=note.id,
        note_type=note.note_type_key,
        deck_id=note.deck_id,
        fields=_field_map(note.fields),
        tags=list(view.tags),
        content_hash=note.content_hash,
        revision=note.revision,
        cards=[
            BridgeCardRefOut(
                card_id=card.card.id,
                card_definition_id=card.definition.id,
                template=card.definition.template_key,
                ordinal=card.definition.ordinal,
            )
            for card in view.cards
        ],
    )


@router.post("/find-related", response_model=BridgeFindRelatedOut)
def find_related(
    body: BridgeFindRelatedSchema,
    principal: BridgeReadDep,
    context: ContextDep,
) -> BridgeFindRelatedOut:
    result = context.retrieval_service.search(
        principal.user_id,
        query=body.query,
        note_id=body.note_id,
        filter_query=body.filter,
        limit=body.limit,
    )
    return BridgeFindRelatedOut(
        items=[
            RetrievalHitOut(
                note_id=hit.note_id,
                deck_id=hit.deck_id,
                note_type=hit.note_type_key,
                fields=_field_map(hit.fields),
                tags=list(hit.tags),
                score=hit.score,
            )
            for hit in result.items
        ],
        indexed=result.indexed,
        total=result.total,
        coverage=result.coverage,
        matched=result.matched,
    )


@router.post("/selection", response_model=SelectionPageOut)
def get_selection(
    body: SelectionRequestSchema,
    principal: BridgeReadDep,
    context: ContextDep,
) -> SelectionPageOut:
    page = context.proposal_service.get_selection(
        principal.user_id,
        SelectionScope(
            note_ids=tuple(body.scope.note_ids),
            query=body.scope.query,
        ),
        offset=body.offset,
        limit=body.limit,
    )
    return SelectionPageOut(
        total=page.total,
        offset=page.offset,
        limit=page.limit,
        has_more=page.has_more,
        items=[
            SelectionNoteOut(
                note_id=item.note_id,
                note_type=item.note_type_key,
                deck_id=item.deck_id,
                preview=item.preview,
                tags=list(item.tags),
            )
            for item in page.items
        ],
    )


@router.post(
    "/tag-proposals",
    response_model=ProposalBatchOut,
    status_code=status.HTTP_201_CREATED,
)
def create_tag_proposal(
    body: CreateTagProposalSchema,
    principal: BridgeProposeDep,
    context: ContextDep,
) -> ProposalBatchOut:
    command = CreateTagProposalCommand(
        client_request_id=body.client_request_id,
        title=(body.title or "").strip(),
        mode=body.mode,
        tags=tuple(body.tags),
        note_ids=tuple(body.note_ids or ()),
        query=body.query or "",
        selection=(
            SelectionScope(
                note_ids=tuple(body.selection.note_ids),
                query=body.selection.query,
            )
            if body.selection is not None
            else None
        ),
    )
    return batch_out(
        context.proposal_service.create_tag_batch(principal.user_id, command)
    )


@router.post(
    "/update-proposals",
    response_model=ProposalBatchOut,
    status_code=status.HTTP_201_CREATED,
)
def create_update_proposal(
    body: CreateUpdateProposalSchema,
    principal: BridgeProposeDep,
    context: ContextDep,
) -> ProposalBatchOut:
    command = CreateUpdateProposalCommand(
        client_request_id=body.client_request_id,
        title=(body.title or "").strip(),
        items=tuple(
            FieldRewrite(
                note_id=item.note_id,
                fields=dict(item.fields),
                reason=item.reason,
            )
            for item in body.items
        ),
        selection=(
            SelectionScope(
                note_ids=tuple(body.selection.note_ids),
                query=body.selection.query,
            )
            if body.selection is not None
            else None
        ),
    )
    return batch_out(
        context.proposal_service.create_update_batch(
            principal.user_id,
            command,
        )
    )


@router.post(
    "/deck-proposals",
    response_model=ProposalBatchOut,
    status_code=status.HTTP_201_CREATED,
)
def create_deck_proposal(
    body: BridgeDeckProposalSchema,
    principal: BridgeProposeDep,
    context: ContextDep,
) -> ProposalBatchOut:
    command = CreateDeckProposalCommand(
        client_request_id=body.client_request_id,
        title=(body.title or "").strip(),
        decks=tuple(
            NewDeck(
                key=deck.key,
                name=deck.name,
                parent_key=deck.parent_key,
                parent_id=deck.parent_id,
                preset_id=deck.preset_id,
            )
            for deck in body.decks
        ),
    )
    return batch_out(
        context.proposal_service.create_deck_batch(
            principal.user_id,
            command,
        )
    )


@router.post(
    "/move-proposals",
    response_model=ProposalBatchOut,
    status_code=status.HTTP_201_CREATED,
)
def create_move_proposal(
    body: BridgeMoveProposalSchema,
    principal: BridgeProposeDep,
    context: ContextDep,
) -> ProposalBatchOut:
    command = CreateMovesProposalCommand(
        client_request_id=body.client_request_id,
        title=(body.title or "").strip(),
        deck_id=body.deck_id,
        note_ids=tuple(body.note_ids or ()),
        query=body.query or "",
    )
    return batch_out(
        context.proposal_service.create_move_batch(
            principal.user_id,
            command,
        )
    )


@router.post(
    "/proposals",
    response_model=ProposalBatchOut,
    status_code=status.HTTP_201_CREATED,
)
def create_proposal(
    body: CreateProposalBatchSchema,
    principal: BridgeProposeDep,
    context: ContextDep,
) -> ProposalBatchOut:
    command = CreateProposalBatchCommand(
        client_request_id=body.client_request_id,
        title=(body.title or "Note drafts")[:200],
        items=tuple(
            CreateNoteProposal(
                deck_id=item.deck_id,
                note_type_key=item.note_type,
                fields=dict(item.fields),
                tags=tuple(item.tags),
                importance_tier=validate_tier(item.importance_tier),
                retention_override=item.retention_override,
                label=item.label,
            )
            for item in body.items
        ),
        source_provider=body.source_provider,
        source_model=body.source_model,
        context_hash=body.context_hash,
        provenance_tag=body.provenance_tag,
    )
    return batch_out(
        context.proposal_service.create_batch(principal.user_id, command)
    )


@router.get("/inbox-summary", response_model=InboxSummaryOut)
def inbox_summary(
    principal: BridgeReadDep,
    context: ContextDep,
) -> InboxSummaryOut:
    summary = context.proposal_service.inbox_summary(principal.user_id)
    return InboxSummaryOut(
        pending_batches=summary.pending_batches,
        pending_items=summary.pending_items,
        by_deck=[
            InboxDeckOut(
                deck_id=row.deck_id,
                deck_name=row.deck_name,
                deck_path=row.deck_path,
                pending_items=row.pending_items,
                batch_ids=list(row.batch_ids),
            )
            for row in summary.by_deck
        ],
        by_kind=dict(summary.by_kind),
    )


def _note_type_out(note_type: NoteType) -> BridgeNoteTypeOut:
    return BridgeNoteTypeOut(
        note_type_id=note_type.id,
        key=note_type.key,
        name=note_type.name,
        kind=note_type.kind,
        allows_multiple_correct=note_type.allows_multiple_correct,
        fields=[
            BridgeFieldOut(
                name=field.name,
                required=field.required,
                field_type=field.field_type,
                ordinal=field.ordinal,
                exclude_from_search=field.exclude_from_search,
            )
            for field in note_type.fields
        ],
        templates=[
            BridgeTemplateOut(
                key=template.key,
                name=template.name,
                ordinal=template.ordinal,
                render={
                    key: value
                    for key, value in template.render.items()
                    if key != "css"
                },
            )
            for template in note_type.templates
        ],
    )
