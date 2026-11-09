"""Media usage counts exposed to the media module.

The media module owns the companion store; this service owns the only read of
main-library note fields, so the boundary stays at an application interface.
"""

from __future__ import annotations

from collections.abc import Mapping
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.shared.media_references import media_ids_in_fields

from .ports import ContentUnitOfWorkFactory


class ContentMediaUsageService:
    def __init__(self, uow_factory: ContentUnitOfWorkFactory) -> None:
        self._uow = uow_factory

    def counts(self, user_id: UserId) -> Mapping[UUID, int]:
        with self._uow() as uow:
            rows = uow.notes.list_live_fields(user_id)
        counts: dict[UUID, int] = {}
        for fields in rows:
            for media_id in media_ids_in_fields(fields):
                counts[media_id] = counts.get(media_id, 0) + 1
        return counts

    def count(self, user_id: UserId, media_id: UUID) -> int:
        return self.counts(user_id).get(media_id, 0)
