"""Search-scoped exports honour an RSD condition."""

from __future__ import annotations

import io
import json
import zipfile
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import pytest
from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, UserId
from pydantic import ValidationError

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.rsd import RsdCondition
from fsrs_cards_api.modules.content.schemas import RsdScopeSchema
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.schemas import SearchScope
from fsrs_cards_api.modules.import_export.service import TransferService

NOW = datetime.now(UTC)


def _deck(content: ContentService, user: UserId) -> UUID:
    preset_id = content.list_decks(user)[0].preset_id
    return content.create_deck(user, name="RSD export", preset_id=preset_id).id


def _studied(
    context: AppContext,
    content: ContentService,
    user: UserId,
    deck_id: UUID,
    front: str,
    *,
    stability: float,
    last_review_days: int,
    tags: tuple[str, ...] = (),
) -> Any:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": front, "back": "Answer"},
            tags=tags,
        ),
    )
    card_id = note.cards[0].card.id
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))
        assert card is not None
        uow.cards.save(
            user,
            replace(
                card,
                state=State.REVIEW,
                step=None,
                stability=stability,
                difficulty=5.0,
                due=NOW + timedelta(days=1),
                last_review=NOW - timedelta(days=last_review_days),
                updated_at=NOW,
                reps=5,
            ),
            expected_version=card.version,
        )
        uow.commit()
    return note


def _scope(
    content: ContentService,
    user: UserId,
    alpha: Any,
    beta: Any,
) -> tuple[SearchScope, Any, Any]:
    target = (NOW + timedelta(days=90)).date()
    values = content.resolve_rsd(
        user,
        [alpha.cards[0].card.id, beta.cards[0].card.id],
        RsdCondition(target_day=target, min_fraction=0.0),
    )
    alpha_value = values[alpha.cards[0].card.id]
    beta_value = values[beta.cards[0].card.id]
    assert alpha_value is not None and beta_value is not None
    assert abs(alpha_value - beta_value) > 0.05
    if alpha_value < beta_value:
        alpha, beta = beta, alpha
        alpha_value, beta_value = beta_value, alpha_value
    bound = (alpha_value + beta_value) / 2
    scope = SearchScope(
        kind="search",
        query="",
        rsd=RsdScopeSchema(target_date=target, min=bound),
    )
    return scope, alpha, beta


def _fixture(
    context: AppContext,
    content: ContentService,
) -> tuple[UserId, SearchScope, Any, Any]:
    user = context.local_profile_id()
    content.ensure_defaults(user)
    deck_id = _deck(content, user)
    alpha = _studied(
        context,
        content,
        user,
        deck_id,
        "Alpha export",
        stability=40.0,
        last_review_days=1,
        tags=("alpha",),
    )
    beta = _studied(
        context,
        content,
        user,
        deck_id,
        "Beta export",
        stability=0.4,
        last_review_days=120,
        tags=("beta",),
    )
    scope, alpha, beta = _scope(content, user, alpha, beta)
    return user, scope, alpha, beta


def test_json_search_scope_exports_only_passing_notes(
    context: AppContext,
    content: ContentService,
    transfer: TransferService,
) -> None:
    user, scope, alpha, beta = _fixture(context, content)
    exported = transfer.export_json(user, scope=scope)
    guids = {note["guid"] for note in exported["notes"]}
    assert guids == {alpha.note.guid}
    assert beta.note.guid not in guids
    assert exported["scope"]["kind"] == "search"
    assert exported["scope"]["rsd"]["target_date"] == scope.rsd.target_date.isoformat()


def test_csv_and_table_exports_honour_rsd(
    context: AppContext,
    content: ContentService,
    transfer: TransferService,
) -> None:
    user, scope, alpha, beta = _fixture(context, content)
    alpha_front = alpha.note.fields["front"]
    beta_front = beta.note.fields["front"]
    csv = transfer.export_csv(user, scope=scope, format="qa")
    assert alpha_front in csv
    assert beta_front not in csv

    notes_table = transfer.export_notes_table(user, scope=scope)
    assert alpha_front in notes_table.content
    assert beta_front not in notes_table.content

    cards_table = transfer.export_cards_table(user, scope=scope)
    assert alpha_front in cards_table.content
    assert beta_front not in cards_table.content


def test_fszd_search_scope_exports_only_passing_notes(
    context: AppContext,
    content: ContentService,
    transfer: TransferService,
) -> None:
    user, scope, alpha, beta = _fixture(context, content)
    bundle = transfer.export_fszd(
        user,
        scope=scope,
        mode="full",
        include_media=False,
    )
    data = bundle.fileobj.read()
    bundle.close()
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        notes = json.loads(archive.read("sections/notes.json"))
    note_ids = {str(note["note_id"]) for note in notes}
    assert note_ids == {str(alpha.note.id)}
    assert str(beta.note.id) not in note_ids


def test_search_scope_without_rsd_is_unchanged(
    context: AppContext,
    content: ContentService,
    transfer: TransferService,
) -> None:
    user, _scope_with_rsd, alpha, beta = _fixture(context, content)
    exported = transfer.export_json(
        user, scope=SearchScope(kind="search", query="")
    )
    guids = {note["guid"] for note in exported["notes"]}
    assert guids == {alpha.note.guid, beta.note.guid}


def test_rsd_scope_requires_a_bound() -> None:
    with pytest.raises(ValidationError):
        RsdScopeSchema(target_date=datetime.now(UTC).date())
