"""Import/export application service."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.import_export.csv_export import export_csv
from fsrs_cards_api.infrastructure.import_export.export_v2 import (
    export_library_v2,
)
from fsrs_cards_api.modules.content.service import ContentService

from .csv import CsvImportCommand, import_csv
from .inspect import inspect_import
from .library_json import (
    library_is_empty,
    merge_library_json,
    parse_library_json,
    restore_library_json,
)
from .notes import ImportReport
from .notes_json import import_notes_json
from .schemas import ImportInspectOut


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
            return export_library_v2(session, user_id)

    def export_csv(
        self,
        user_id: UserId,
        *,
        deck_id: UUID | None = None,
        note_type: str | None = None,
        delimiter: str = ",",
    ) -> str:
        if note_type is not None:
            self._content.get_note_type_by_key(user_id, note_type)
        with self._session_factory() as session:
            return export_csv(
                session,
                user_id,
                deck_id=deck_id,
                note_type=note_type,
                delimiter=delimiter,
            )

    def inspect_import(
        self,
        user_id: UserId,
        *,
        content: str,
        note_type_key: str | None,
        delimiter: str | None,
        has_header: bool | None,
    ) -> ImportInspectOut:
        return inspect_import(
            self._content,
            self._session_factory,
            user_id,
            content=content,
            note_type_key=note_type_key,
            delimiter=delimiter,
            has_header=has_header,
        )

    def import_csv(
        self,
        user_id: UserId,
        command: CsvImportCommand,
    ) -> ImportReport:
        return import_csv(self._content, user_id, command)

    def import_library_json(
        self,
        user_id: UserId,
        *,
        content: str,
        mode: str,
        existing_notes: str,
        match_scope: str,
        tag_all: tuple[str, ...],
        tag_updated: tuple[str, ...],
    ) -> tuple[str, ImportReport, dict[str, int]]:
        payload = parse_library_json(content)
        resolved = mode
        if resolved == "auto":
            with self._session_factory() as session:
                resolved = (
                    "restore"
                    if library_is_empty(session, user_id)
                    else "merge"
                )
        if resolved == "restore":
            report, counts = restore_library_json(
                self._session_factory,
                self._content,
                user_id,
                payload,
            )
            return resolved, report, counts
        report, counts = merge_library_json(
            self._session_factory,
            self._content,
            user_id,
            payload,
            existing_notes=existing_notes,
            match_scope=match_scope,
            tag_all=tag_all,
            tag_updated=tag_updated,
        )
        return resolved, report, counts

    def import_notes_json(
        self,
        user_id: UserId,
        *,
        content: str,
        note_type_key: str,
        deck_id: UUID,
        existing_notes: str,
        match_scope: str,
        tag_all: tuple[str, ...],
        tag_updated: tuple[str, ...],
        default_priority: int,
        default_retention: float | None,
    ) -> ImportReport:
        return import_notes_json(
            self._content,
            user_id,
            content=content,
            note_type_key=note_type_key,
            deck_id=deck_id,
            existing_notes=existing_notes,
            match_scope=match_scope,
            tag_all=tag_all,
            tag_updated=tag_updated,
            default_priority=default_priority,
            default_retention=default_retention,
        )
