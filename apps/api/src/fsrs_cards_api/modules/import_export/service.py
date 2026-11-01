"""Import/export application service."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any
from uuid import UUID

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.import_export.csv_export import export_csv
from fsrs_cards_api.infrastructure.import_export.library import (
    export_library,
    import_library,
)
from fsrs_cards_api.modules.content.service import ContentService

from .csv import CsvImportCommand, CsvImportReport, import_csv


class TransferService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        content: ContentService,
        clock: Clock,
    ) -> None:
        self._session_factory = session_factory
        self._content = content
        self._clock = clock

    def export_json(self, user_id: UserId) -> dict[str, Any]:
        with self._session_factory() as session:
            return export_library(session, user_id)

    def import_json(
        self,
        user_id: UserId,
        payload: Mapping[str, Any],
    ) -> dict[str, int]:
        with self._session_factory() as session:
            counts = import_library(session, user_id, payload)
            session.commit()
            return counts

    def export_csv(
        self,
        user_id: UserId,
        *,
        deck_id: UUID | None = None,
        delimiter: str = ",",
    ) -> str:
        with self._session_factory() as session:
            return export_csv(
                session,
                user_id,
                deck_id=deck_id,
                delimiter=delimiter,
            )

    def import_csv(
        self,
        user_id: UserId,
        command: CsvImportCommand,
    ) -> CsvImportReport:
        return import_csv(self._content, user_id, command)
