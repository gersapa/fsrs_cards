"""Row/domain mapping for presentations."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from fsrs_cards_api.modules.reviews.models import (
    PresentationOptionRecord,
    PresentationRecord,
)

Row = Mapping[Any, Any]


def presentation_to_values(record: PresentationRecord) -> dict[str, Any]:
    return {
        "presentation_id": record.id,
        "user_id": record.user_id,
        "card_id": record.card_id,
        "review_log_id": record.review_log_id,
        "created_at": record.created_at,
        "served_at": record.served_at,
        "answered_at": record.answered_at,
        "selected_option_id": record.selected_option_id,
        "is_correct": record.is_correct,
    }


def presentation_from_row(
    row: Row,
    options: Sequence[PresentationOptionRecord],
) -> PresentationRecord:
    return PresentationRecord(
        id=row["presentation_id"],
        user_id=row["user_id"],
        card_id=row["card_id"],
        review_log_id=row["review_log_id"],
        created_at=row["created_at"],
        served_at=row["served_at"],
        answered_at=row["answered_at"],
        selected_option_id=row["selected_option_id"],
        is_correct=row["is_correct"],
        options=tuple(options),
    )
