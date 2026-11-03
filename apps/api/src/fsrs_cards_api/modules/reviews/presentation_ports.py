"""Ports for multiple-choice presentation persistence."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Protocol, Self
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from .models import PresentationRecord


class PresentationRepository(Protocol):
    def add(self, user_id: UserId, record: PresentationRecord) -> None: ...

    def get(self, user_id: UserId, presentation_id: UUID) -> PresentationRecord | None: ...

    def previous_completed(
        self,
        user_id: UserId,
        card_id: UUID,
    ) -> PresentationRecord | None: ...

    def answer(
        self,
        user_id: UserId,
        presentation_id: UUID,
        *,
        selected_option_id: UUID | None,
        is_correct: bool,
        answered_at: datetime,
    ) -> bool: ...

    def mark_selected(
        self,
        presentation_id: UUID,
        *,
        selected_option_ids: Sequence[UUID],
    ) -> None: ...

    def link_review_log(
        self,
        user_id: UserId,
        presentation_id: UUID,
        *,
        log_id: UUID,
        linked_at: datetime,
    ) -> bool: ...


class PresentationUnitOfWork(Protocol):
    presentations: PresentationRepository

    def __enter__(self) -> Self: ...

    def __exit__(self, *exc: object) -> None: ...

    def commit(self) -> None: ...

    def rollback(self) -> None: ...


class PresentationUnitOfWorkFactory(Protocol):
    def __call__(self) -> PresentationUnitOfWork: ...
