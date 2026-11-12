"""Import/export application service."""

from __future__ import annotations

from typing import Any, BinaryIO
from uuid import UUID

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.import_export.csv_export import export_csv
from fsrs_cards_api.infrastructure.import_export.export_v2 import (
    export_library_v2,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.media.service import MediaService
from fsrs_cards_api.shared.generation import bump_retrieval_generation

from .csv import CsvImportCommand, import_csv
from .errors import ExportScopeError
from .fszc import FSZC_FORMAT_VERSION, import_container, parse_container
from .inspect import inspect_import
from .library_json import (
    library_is_empty,
    merge_library_json,
    parse_library_json,
    restore_library_json,
)
from .notes import ImportReport, NoteImportOptions
from .notes_json import import_notes_json
from .schemas import (
    CollectionScope,
    DeckScope,
    ExportScopeType,
    FszcImportOptionsSchema,
    FszcInspectOut,
    FszcNoteTypeOut,
    FszcRecordIssueOut,
    FszcRecordSampleOut,
    ImportInspectOut,
    NotesScope,
    SearchScope,
)


def _truncate(value: str, limit: int = 400) -> str:
    if len(value) <= limit:
        return value
    return value[:limit] + "…"


class TransferService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        content: ContentService,
        clock: Clock,
        media: MediaService,
    ) -> None:
        self._session_factory = session_factory
        self._content = content
        self._clock = clock
        self._media = media

    def export_json(
        self,
        user_id: UserId,
        *,
        scope: ExportScopeType | None = None,
    ) -> dict[str, Any]:
        if scope is None or isinstance(scope, CollectionScope):
            with self._session_factory() as session:
                return export_library_v2(session, user_id)
        note_ids, deck_ids, scope_meta = self._resolve_json_scope(user_id, scope)
        with self._session_factory() as session:
            return export_library_v2(
                session,
                user_id,
                note_ids=note_ids,
                deck_ids=deck_ids,
                scope=scope_meta,
            )

    def export_csv(
        self,
        user_id: UserId,
        *,
        deck_id: UUID | None = None,
        note_type: str | None = None,
        delimiter: str = ",",
        scope: NotesScope | SearchScope | None = None,
        include_metadata: bool = True,
    ) -> str:
        note_ids: set[UUID] | None = None
        if scope is not None:
            note_ids = self._resolve_csv_scope(user_id, scope)
            deck_id = None
        if note_type is not None:
            self._content.get_note_type_by_key(user_id, note_type)
        with self._session_factory() as session:
            return export_csv(
                session,
                user_id,
                deck_id=deck_id,
                note_type=note_type,
                delimiter=delimiter,
                note_ids=note_ids,
                include_metadata=include_metadata,
            )

    def _resolve_json_scope(
        self,
        user_id: UserId,
        scope: ExportScopeType,
    ) -> tuple[set[UUID] | None, set[UUID] | None, dict[str, Any]]:
        if isinstance(scope, NotesScope):
            note_ids = self._resolve_note_selection(user_id, scope)
            return note_ids, None, {"kind": "notes"}
        if isinstance(scope, SearchScope):
            note_ids = self._content.search_note_ids(user_id, scope.query)
            return (
                note_ids,
                None,
                {"kind": "search", "query": scope.query},
            )
        if isinstance(scope, DeckScope):
            subtree = self._content.deck_subtree_ids(user_id, scope.deck_id)
            deck_ids = (
                set(subtree) if scope.include_subdecks else {scope.deck_id}
            )
            return (
                None,
                deck_ids,
                {
                    "kind": "deck",
                    "deck_id": str(scope.deck_id),
                    "include_subdecks": scope.include_subdecks,
                },
            )
        raise ExportScopeError("Unsupported JSON export scope.")

    def _resolve_csv_scope(
        self,
        user_id: UserId,
        scope: NotesScope | SearchScope,
    ) -> set[UUID]:
        if isinstance(scope, NotesScope):
            return self._resolve_note_selection(user_id, scope)
        if isinstance(scope, SearchScope):
            return self._content.search_note_ids(user_id, scope.query)
        raise ExportScopeError("CSV export supports note or search scopes only.")

    def _resolve_note_selection(
        self,
        user_id: UserId,
        scope: NotesScope,
    ) -> set[UUID]:
        entries = self._content.list_note_guid_index(user_id)
        by_guid = {entry.guid: entry for entry in entries}
        by_id = {entry.note_id: entry for entry in entries}
        selected: set[UUID] = set()
        missing: list[str] = []
        for guid in scope.note_guids:
            entry = by_guid.get(guid)
            if entry is None or entry.deleted_at is not None:
                missing.append(guid)
            else:
                selected.add(entry.note_id)
        for note_id in scope.note_ids:
            entry = by_id.get(note_id)
            if entry is None or entry.deleted_at is not None:
                missing.append(str(note_id))
            else:
                selected.add(note_id)
        if missing:
            preview = ", ".join(sorted(missing)[:20])
            raise ExportScopeError(f"Unknown or deleted note: {preview}")
        if not selected:
            raise ExportScopeError("Choose at least one note to export.")
        return selected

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

    def inspect_fszc(
        self,
        user_id: UserId,
        fileobj: BinaryIO,
    ) -> FszcInspectOut:
        container = parse_container(fileobj)
        hint = container.note_type_hint
        hint_fold = hint.casefold()
        candidates = [
            note_type
            for note_type in self._content.list_note_types(
                user_id, include_hidden=True
            )
            if note_type.kind == "multiple_choice"
        ]
        matches = [
            note_type
            for note_type in candidates
            if note_type.key.casefold() == hint_fold
            or note_type.name.casefold() == hint_fold
        ]
        warnings = list(container.warnings)
        if not matches:
            warnings.append(
                f"No Multiple Choice note type matches {hint!r}; "
                "choose the target in Import options."
            )
        field_names = sorted(
            {
                name
                for record in container.records
                for name in record.fields
            }
        )
        return FszcInspectOut(
            format_version=FSZC_FORMAT_VERSION,
            note_type_hint=hint,
            record_count=container.record_count,
            media_count=len(container.media),
            media_bytes=container.media_bytes,
            container_size=container.container_size,
            field_names=field_names,
            note_types=[
                FszcNoteTypeOut(
                    key=note_type.key,
                    name=note_type.name,
                    is_builtin=note_type.is_builtin,
                    fields=list(note_type.field_names),
                    matches_hint=note_type in matches,
                )
                for note_type in candidates
            ],
            samples=[
                FszcRecordSampleOut(
                    record=record.index,
                    filename=record.filename,
                    fields={
                        name: _truncate(value)
                        for name, value in record.fields.items()
                    },
                    tags=list(record.tags),
                    guid=record.guid,
                    source_id=record.source_id,
                )
                for record in container.records[:5]
            ],
            warnings=warnings,
            errors=[
                FszcRecordIssueOut(
                    code=error.code,
                    message=error.message,
                    record=error.index,
                )
                for error in container.record_errors
            ],
        )

    def import_fszc(
        self,
        user_id: UserId,
        fileobj: BinaryIO,
        *,
        options: FszcImportOptionsSchema,
    ) -> tuple[ImportReport, dict[str, int]]:
        return import_container(
            fileobj,
            content_service=self._content,
            media_service=self._media,
            user_id=user_id,
            options=NoteImportOptions(
                note_type_key=options.note_type,
                deck_id=options.deck_id,
                existing_notes=options.existing_notes,
                match_scope=options.match_scope,
                tag_all=tuple(options.tag_all),
                tag_updated=tuple(options.tag_updated),
                default_priority=options.default_priority,
                default_retention=options.default_retention,
            ),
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
            bump_retrieval_generation()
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
        bump_retrieval_generation()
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
