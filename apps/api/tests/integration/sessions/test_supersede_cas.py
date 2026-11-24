"""The plan-supersede compare-and-set guard (ADR 0195)."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.exam_planning.errors import ExamPlanSuperseded
from fsrs_cards_api.modules.exam_planning.models import (
    CreateExamPlanCommand,
    ExamPlanScopeCommand,
)

NOW = datetime.now(UTC)


def _deck(content: ContentService, user: object):
    preset_id = content.list_decks(user)[0].preset_id  # type: ignore[arg-type]
    return content.create_deck(
        user,  # type: ignore[arg-type]
        name="Supersede deck",
        preset_id=preset_id,
    )


def _note(content: ContentService, user: object, deck_id) -> None:
    content.create_note(
        user,  # type: ignore[arg-type]
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id,
            fields={"front": "Supersede", "back": "A"},
        ),
    )


def _plan(context: AppContext, user: object, deck_id):
    return context.exam_plan_service.create(
        user,  # type: ignore[arg-type]
        CreateExamPlanCommand(
            exam_at=NOW + timedelta(hours=24),
            daily_attempt_cap=10,
            optimizer="greedy",
            scope=ExamPlanScopeCommand(deck_ids=(deck_id,)),
        ),
    )


def test_supersede_is_compare_and_set(
    context: AppContext,
    content: ContentService,
    user: object,
) -> None:
    deck = _deck(content, user)
    _note(content, user, deck.id)
    first = _plan(context, user, deck.id)
    replacement = _plan(context, user, deck.id)
    fresh = replace(
        replacement,
        plan_id=uuid4(),
        supersedes_plan_id=first.plan_id,
    )
    repository = context.exam_plan_service._repository

    repository.supersede_and_save(user, first.plan_id, fresh)  # type: ignore[arg-type]

    with pytest.raises(ExamPlanSuperseded):
        repository.supersede_and_save(  # type: ignore[arg-type]
            user,
            first.plan_id,
            replace(fresh, plan_id=uuid4()),
        )
    assert context.exam_plan_service.latest(user) is not None  # type: ignore[arg-type]
