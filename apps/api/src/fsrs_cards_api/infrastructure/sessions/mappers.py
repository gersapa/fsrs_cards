"""Row/domain mapping for session tables."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from fsrs_core.kernel.ids import CardId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay

from fsrs_cards_api.modules.sessions.models import ReviewSession, SessionItem

Row = Mapping[Any, Any]


def session_to_values(session: ReviewSession) -> dict[str, Any]:
    return {
        "session_id": session.id,
        "user_id": session.user_id,
        "mode": session.mode,
        "allow_ahead": session.allow_ahead,
        "scope_schema_version": session.scope_schema_version,
        "scope_json": session.scope_json,
        "settings_schema_version": session.settings_schema_version,
        "settings_json": session.settings_json,
        "seed": session.seed,
        "target_count": session.target_count,
        "coverage_json": session.coverage_json,
        "queue_as_of": session.queue_as_of,
        "status": session.status,
        "ended_reason": session.ended_reason,
        "created_at": session.created_at,
        "updated_at": session.updated_at,
        "ended_at": session.ended_at,
        "deleted_at": session.deleted_at,
    }


def session_from_row(row: Row) -> ReviewSession:
    return ReviewSession(
        id=row["session_id"],
        user_id=UserId(row["user_id"]),
        mode=row["mode"],
        allow_ahead=row["allow_ahead"],
        scope_schema_version=row["scope_schema_version"],
        scope_json=row["scope_json"],
        settings_schema_version=row["settings_schema_version"],
        settings_json=row["settings_json"],
        seed=row["seed"],
        target_count=row["target_count"],
        coverage_json=row["coverage_json"],
        queue_as_of=row["queue_as_of"],
        status=row["status"],
        ended_reason=row["ended_reason"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        ended_at=row["ended_at"],
        deleted_at=row["deleted_at"],
    )


def item_to_values(item: SessionItem) -> dict[str, Any]:
    return {
        "item_id": item.id,
        "user_id": item.user_id,
        "session_id": item.session_id,
        "card_id": item.card_id,
        "source_kind": item.source_kind,
        "status": item.status,
        "log_id": item.log_id,
        "ordinal": item.ordinal,
        "original_due": item.original_due,
        "study_day": item.study_day.value,
        "created_at": item.created_at,
        "updated_at": item.updated_at,
        "reviewed_at": item.reviewed_at,
    }


def item_from_row(row: Row) -> SessionItem:
    return SessionItem(
        id=row["item_id"],
        user_id=UserId(row["user_id"]),
        session_id=row["session_id"],
        card_id=CardId(row["card_id"]),
        source_kind=row["source_kind"],
        status=row["status"],
        log_id=ReviewLogId(row["log_id"]) if row["log_id"] is not None else None,
        ordinal=row["ordinal"],
        original_due=row["original_due"],
        study_day=StudyDay(row["study_day"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        reviewed_at=row["reviewed_at"],
    )
