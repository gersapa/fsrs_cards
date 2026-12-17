"""Import/export application service."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path
from typing import Any, BinaryIO, Literal
from uuid import UUID

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import UserId
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.content.models import (
    card_definitions,
)
from fsrs_cards_api.infrastructure.content.models import (
    notes as notes_table,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import (
    cards as cards_table,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import (
    review_logs,
)
from fsrs_cards_api.infrastructure.import_export.cards_table import (
    export_cards_table,
)
from fsrs_cards_api.infrastructure.import_export.csv_export import export_csv
from fsrs_cards_api.infrastructure.import_export.export_v2 import (
    export_library_v2,
)
from fsrs_cards_api.infrastructure.import_export.fszc_export import (
    export_fszc,
)
from fsrs_cards_api.infrastructure.import_export.notes_table import (
    TableExport,
    export_notes_table,
)
from fsrs_cards_api.modules.content.errors import InvalidNoteType
from fsrs_cards_api.modules.content.models import NoteType
from fsrs_cards_api.modules.content.multiple_choice import choice_number
from fsrs_cards_api.modules.content.note_type_definition import (
    NoteTypeDefinition,
    suffixed_note_type_name,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.media.service import MediaService
from fsrs_cards_api.shared.generation import bump_retrieval_generation
from fsrs_cards_api.shared.media_references import media_ids_in_text

from . import archive as fmt
from . import zip_guard
from .archive import ARCHIVE_FORMAT
from .archive_export import ArchiveExportBundle, export_archive
from .archive_import import (
    inspect_archive,
    load_archive,
    merge_archive,
    restore_archive,
)
from .csv import CsvImportCommand, import_csv
from .errors import (
    ArchiveCancelled,
    ArchiveFormatError,
    ExportScopeError,
    ImportProgressNotFound,
    ImportValidationError,
)
from .fszc import FSZC_FORMAT, FSZC_FORMAT_VERSION, import_container, parse_container
from .inspect import archive_inspect_out, inspect_import, split_set_out
from .library_json import (
    library_is_empty,
    merge_library_json,
    parse_library_json,
    restore_library_json,
)
from .note_type import (
    NOTE_TYPE_FORMAT_VERSION,
    decode_note_type_document,
    note_type_document,
    parse_note_type_document,
)
from .notes import ImportReport, NoteImportOptions
from .progress import ImportProgressRegistry, ProgressSnapshot, StageTable
from .reports import ImportReportRegistry, StoredImportReport
from .schemas import (
    CollectionScope,
    DeckScope,
    ExportScopeType,
    FileInspectOut,
    FszcImportOptionsSchema,
    FszcInspectOut,
    FszcNoteTypeOut,
    FszcRecordIssueOut,
    FszcRecordSampleOut,
    FszImportOptionsSchema,
    ImportInspectOut,
    NotesScope,
    NoteTypeDocumentOut,
    NoteTypeFieldPreviewOut,
    NoteTypeImportInspectOut,
    NoteTypeImportIssueOut,
    NoteTypeOptionsPreviewOut,
    NoteTypeTemplatePreviewOut,
    SearchScope,
)
from .set_import import SetBegin, SetImportRegistry, SetState


def _truncate(value: str, limit: int = 400) -> str:
    if len(value) <= limit:
        return value
    return value[:limit] + "…"


_KIND_PRECEDENCE = ("image_occlusion", "multiple_choice", "cloze")


def _definition_kind(definition: NoteTypeDefinition) -> str:
    kinds = {
        str(template.render.get("kind", "basic"))
        for template in definition.templates
    }
    for kind in _KIND_PRECEDENCE:
        if kind in kinds:
            return kind
    return "basic"


def _note_type_preview(
    definition: NoteTypeDefinition,
    *,
    exported_at: str | None,
    source_kind: Literal["builtin", "custom"] | None,
    source_key: str | None,
    proposed_name: str,
    warnings: Sequence[str],
    errors: Sequence[NoteTypeImportIssueOut],
) -> NoteTypeImportInspectOut:
    fields = [
        NoteTypeFieldPreviewOut(
            name=field.name,
            field_type=field.field_type,
            required=field.required,
            ordinal=field.ordinal,
            sort_field=field.ordinal == definition.sort_field_ordinal,
            html_editor=field.html_editor,
            rtl=field.rtl,
            collapsed=field.collapsed,
            exclude_from_search=field.exclude_from_search,
        )
        for field in definition.fields
    ]
    choice_count = sum(
        1
        for field in definition.fields
        if choice_number(field.name) is not None
    )
    templates = [
        NoteTypeTemplatePreviewOut(
            key=template.key,
            name=template.name,
            ordinal=template.ordinal,
            kind=str(template.render.get("kind", "basic")),
            answer_mode=(
                template.render.get("answer_mode")
                if isinstance(template.render.get("answer_mode"), str)
                else None
            ),
            requires_field=(
                template.render.get("requires_field")
                if isinstance(template.render.get("requires_field"), str)
                else None
            ),
            has_css=bool(template.render.get("css")),
            choice_count=choice_count,
            correct_field=(
                template.render.get("correct_field")
                if isinstance(template.render.get("correct_field"), str)
                else None
            ),
        )
        for template in definition.templates
    ]
    sort_field_name = next(
        (
            field.name
            for field in definition.fields
            if field.ordinal == definition.sort_field_ordinal
        ),
        None,
    )
    return NoteTypeImportInspectOut(
        format_version=NOTE_TYPE_FORMAT_VERSION,
        exported_at=exported_at,
        source_kind=source_kind,
        source_key=source_key,
        name=definition.name,
        proposed_name=proposed_name,
        kind=_definition_kind(definition),
        field_count=len(definition.fields),
        template_count=len(definition.templates),
        fields=fields,
        templates=templates,
        options=NoteTypeOptionsPreviewOut(
            latex_svg=definition.latex_svg,
            allows_multiple_correct=definition.allows_multiple_correct,
            quick_add=definition.quick_add,
            has_latex_header=bool(definition.latex_header),
            has_latex_footer=bool(definition.latex_footer),
            sort_field_name=sort_field_name,
        ),
        can_import=not errors,
        warnings=[
            NoteTypeImportIssueOut(code="warning", message=message)
            for message in warnings
        ],
        errors=list(errors),
    )


def _invalid_note_type_preview(
    payload: dict[str, Any],
    message: str,
) -> NoteTypeImportInspectOut:
    note_type = payload.get("note_type")
    raw_name: object = (
        note_type.get("name") if isinstance(note_type, dict) else None
    )
    name = raw_name if isinstance(raw_name, str) else "Note type"
    source = payload.get("source")
    source_kind: Literal["builtin", "custom"] | None = None
    source_key: str | None = None
    if isinstance(source, dict):
        kind_value = source.get("kind")
        if kind_value == "builtin":
            source_kind = "builtin"
        elif kind_value == "custom":
            source_kind = "custom"
        if isinstance(source.get("key"), str):
            source_key = source["key"]
    exported_at = payload.get("exported_at")
    return NoteTypeImportInspectOut(
        format_version=NOTE_TYPE_FORMAT_VERSION,
        exported_at=exported_at if isinstance(exported_at, str) else None,
        source_kind=source_kind,
        source_key=source_key,
        name=name,
        proposed_name=name,
        kind="unknown",
        field_count=0,
        template_count=0,
        options=NoteTypeOptionsPreviewOut(
            latex_svg=False,
            allows_multiple_correct=False,
            quick_add=False,
            has_latex_header=False,
            has_latex_footer=False,
            sort_field_name=None,
        ),
        can_import=False,
        errors=[
            NoteTypeImportIssueOut(
                code="invalid_note_type",
                message=message,
            )
        ],
    )


def _require_archive_kind(manifest: Any, expected: str | None) -> None:
    if expected is None:
        return
    kind = getattr(manifest, "kind", "collection")
    if expected == "collection" and kind != "collection":
        raise ArchiveFormatError(
            "This is a deck/notes archive; use the deck archive import."
        )
    if expected == "deck" and kind not in ("deck", "notes"):
        raise ArchiveFormatError(
            "This is a full collection archive; use the collection archive import."
        )


FSZC_IMPORT_STAGES: StageTable = (
    ("reading", "records", False),
    ("media", "media", False),
    ("notes", "records", True),
)
FSZ_IMPORT_STAGES: StageTable = (
    ("reading", "sections", False),
    ("media", "media", False),
    ("notes", "records", True),
)
FSZ_EXPORT_STAGES: StageTable = (
    ("reading", "sections", True),
    ("media", "media", False),
    ("writing", "records", False),
)
FSZC_EXPORT_STAGES: StageTable = (
    ("reading", "records", True),
    ("media", "media", False),
    ("writing", "records", False),
)


class TransferService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        content: ContentService,
        clock: Clock,
        media: MediaService,
        progress: ImportProgressRegistry | None = None,
        reports: ImportReportRegistry | None = None,
        set_imports: SetImportRegistry | None = None,
    ) -> None:
        self._session_factory = session_factory
        self._content = content
        self._clock = clock
        self._media = media
        self._progress = progress or ImportProgressRegistry()
        self._reports = reports or ImportReportRegistry()
        self._set_imports = set_imports or SetImportRegistry()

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
        deck_ids: set[UUID] | None = None,
        note_type: str | None = None,
        delimiter: str = "\t",
        scope: CollectionScope | DeckScope | NotesScope | SearchScope | None = None,
        format: str = "qa",
        include_guid: bool = True,
    ) -> str:
        note_ids: set[UUID] | None = None
        if scope is not None:
            note_ids, deck_ids = self._resolve_csv_scope(user_id, scope)
            deck_id = None
        if note_type is not None:
            self._content.get_note_type_by_key(user_id, note_type)
        with self._session_factory() as session:
            return export_csv(
                session,
                user_id,
                deck_id=deck_id,
                deck_ids=deck_ids,
                note_type=note_type,
                delimiter=delimiter,
                note_ids=note_ids,
                format=format,
                include_guid=include_guid,
            )

    def export_notes_table(
        self,
        user_id: UserId,
        *,
        scope: CollectionScope | DeckScope | NotesScope | SearchScope,
        note_type: str | None = None,
        delimiter: str = "\t",
        html: bool = True,
        include_note_type: bool = False,
        include_deck: bool = False,
        include_tags: bool = True,
        include_guid: bool = True,
        include_importance: bool = True,
        include_retention: bool = True,
    ) -> TableExport:
        note_ids, deck_ids = self._resolve_csv_scope(user_id, scope)
        with self._session_factory() as session:
            return export_notes_table(
                session,
                user_id,
                note_ids=note_ids,
                deck_ids=deck_ids,
                note_type=note_type,
                delimiter=delimiter,
                html=html,
                include_note_type=include_note_type,
                include_deck=include_deck,
                include_tags=include_tags,
                include_guid=include_guid,
                include_importance=include_importance,
                include_retention=include_retention,
            )

    def export_cards_table(
        self,
        user_id: UserId,
        *,
        scope: CollectionScope | DeckScope | NotesScope | SearchScope,
        delimiter: str = "\t",
        html: bool = True,
    ) -> TableExport:
        note_ids, deck_ids = self._resolve_csv_scope(user_id, scope)
        with self._session_factory() as session:
            return export_cards_table(
                session,
                self._content,
                user_id,
                note_ids=note_ids,
                deck_ids=deck_ids,
                delimiter=delimiter,
                html=html,
            )

    def export_note_type(
        self,
        user_id: UserId,
        note_type_id: UUID,
    ) -> NoteTypeDocumentOut:
        note_type = self._content.get_note_type(user_id, note_type_id)
        return note_type_document(
            note_type,
            exported_at=self._clock.now_utc(),
        )

    def export_fszc(
        self,
        user_id: UserId,
        *,
        scope: CollectionScope | DeckScope | NotesScope | SearchScope,
        qbank_id: str,
        year: str,
        deck_path: str | None,
        include_media: bool,
        progress_id: str | None = None,
    ) -> ArchiveExportBundle:
        note_ids, deck_ids = self._resolve_csv_scope(user_id, scope)
        reporter = (
            self._progress.begin(
                user_id, progress_id, stages=FSZC_EXPORT_STAGES
            )
            if progress_id is not None
            else None
        )
        try:
            bundle = export_fszc(
                self._session_factory,
                user_id,
                content_service=self._content,
                media_service=self._media,
                note_ids=note_ids,
                deck_ids=deck_ids,
                qbank_id=qbank_id,
                year=year,
                deck_path=deck_path,
                include_media=include_media,
                now=self._clock.now_utc(),
                reporter=reporter,
            )
        except ArchiveCancelled:
            if reporter is not None:
                reporter.finish()
            raise
        except Exception:
            if reporter is not None:
                reporter.fail("The export failed.")
            raise
        if reporter is not None:
            reporter.finish()
        return bundle

    def export_fszc_summary(
        self,
        user_id: UserId,
        *,
        scope: CollectionScope | DeckScope | NotesScope | SearchScope,
    ) -> dict[str, Any]:
        note_ids, deck_ids = self._resolve_csv_scope(user_id, scope)
        conditions = [
            notes_table.c.user_id == user_id,
            notes_table.c.deleted_at.is_(None),
        ]
        if deck_ids is not None:
            conditions.append(notes_table.c.deck_id.in_(list(deck_ids)))
        with self._session_factory() as session:
            rows = session.execute(
                select(
                    notes_table.c.note_id,
                    notes_table.c.note_type_id,
                    notes_table.c.fields,
                )
                .where(*conditions)
            ).all()
        if note_ids is not None:
            wanted = set(note_ids)
            rows = [row for row in rows if row[0] in wanted]
        type_ids = {row[1] for row in rows}
        note_type_name: str | None = None
        if len(type_ids) == 1:
            note_type = self._content.get_note_type(
                user_id, next(iter(type_ids))
            )
            note_type_name = note_type.name
        media_ids: set[UUID] = set()
        for _note_id, _type_id, fields in rows:
            envelope = fields or {}
            values = (
                envelope.get("values")
                if isinstance(envelope, dict)
                else None
            )
            for value in (values or envelope).values():
                if isinstance(value, str):
                    media_ids.update(media_ids_in_text(value))
        return {
            "records": len(rows),
            "note_type": note_type_name,
            "media_count": len(media_ids),
        }

    def export_fsz(
        self,
        user_id: UserId,
        *,
        mode: str,
        include_media: bool,
        include_presets: bool = True,
        progress_id: str | None = None,
    ) -> ArchiveExportBundle:
        reporter = (
            self._progress.begin(
                user_id, progress_id, stages=FSZ_EXPORT_STAGES
            )
            if progress_id is not None
            else None
        )
        try:
            bundle = export_archive(
                self._session_factory,
                user_id,
                mode=mode,
                include_media=include_media,
                include_presets=include_presets,
                media_service=self._media,
                now=self._clock.now_utc(),
                reporter=reporter,
            )
        except ArchiveCancelled:
            if reporter is not None:
                reporter.finish()
            raise
        except Exception:
            if reporter is not None:
                reporter.fail("The export failed.")
            raise
        if reporter is not None:
            reporter.finish()
        return bundle

    def export_fszd(
        self,
        user_id: UserId,
        *,
        scope: DeckScope | NotesScope | SearchScope,
        mode: str,
        include_media: bool,
        include_presets: bool = True,
        progress_id: str | None = None,
    ) -> ArchiveExportBundle:
        note_ids, deck_ids, scope_meta = self._resolve_json_scope(
            user_id, scope
        )
        kind = "deck" if isinstance(scope, DeckScope) else "notes"
        reporter = (
            self._progress.begin(
                user_id, progress_id, stages=FSZ_EXPORT_STAGES
            )
            if progress_id is not None
            else None
        )
        try:
            bundle = export_archive(
                self._session_factory,
                user_id,
                mode=mode,
                include_media=include_media,
                media_service=self._media,
                now=self._clock.now_utc(),
                reporter=reporter,
                note_ids=note_ids,
                deck_ids=deck_ids,
                kind=kind,
                scope=scope_meta,
                include_presets=include_presets,
            )
        except ArchiveCancelled:
            if reporter is not None:
                reporter.finish()
            raise
        except Exception:
            if reporter is not None:
                reporter.fail("The export failed.")
            raise
        if reporter is not None:
            reporter.finish()
        return bundle

    def fsz_summary(
        self,
        user_id: UserId,
        *,
        mode: str,
    ) -> dict[str, int]:
        active_only = mode == "fresh"
        with self._session_factory() as session:
            notes_query = select(func.count()).select_from(notes_table).where(
                notes_table.c.user_id == user_id
            )
            if active_only:
                notes_query = notes_query.where(
                    notes_table.c.deleted_at.is_(None)
                )
            notes_count = int(session.execute(notes_query).scalar_one())
            if active_only:
                cards_count = int(
                    session.execute(
                        select(func.count())
                        .select_from(card_definitions)
                        .join(
                            notes_table,
                            notes_table.c.note_id == card_definitions.c.note_id,
                        )
                        .where(
                            card_definitions.c.user_id == user_id,
                            card_definitions.c.deleted_at.is_(None),
                            notes_table.c.deleted_at.is_(None),
                        )
                    ).scalar_one()
                )
            else:
                cards_count = int(
                    session.execute(
                        select(func.count())
                        .select_from(cards_table)
                        .where(cards_table.c.user_id == user_id)
                    ).scalar_one()
                )
            logs_count = (
                0
                if active_only
                else int(
                    session.execute(
                        select(func.count())
                        .select_from(review_logs)
                        .where(review_logs.c.user_id == user_id)
                    ).scalar_one()
                )
            )
        media = self._media.list_archive_media(user_id)
        return {
            "notes": notes_count,
            "cards": cards_count,
            "review_logs": logs_count,
            "media": len(media),
            "media_bytes": sum(item.byte_size for item, _tags in media),
        }

    def inspect_fsz(
        self,
        user_id: UserId,
        fileobj: BinaryIO,
        *,
        expected_kind: str | None = None,
    ) -> Any:
        loaded = load_archive(fileobj)
        try:
            _require_archive_kind(loaded.manifest, expected_kind)
            return inspect_archive(loaded, self._session_factory, user_id)
        finally:
            loaded.close()

    def inspect_fszd(self, user_id: UserId, fileobj: BinaryIO) -> Any:
        return self.inspect_fsz(
            user_id, fileobj, expected_kind="deck"
        )

    # -- unified file inspection -------------------------------------------

    _EXTENSIONS = {
        "csv": {".csv", ".tsv", ".txt"},
        "json": {".json"},
        "fsz": {".fsz"},
        "fszd": {".fszd"},
        "fszc": {".fszc"},
    }
    # Inline CSV/JSON inspection parses the whole upload, so bound the read;
    # archives are read from the upload file through the ZIP guard.
    _MAX_INSPECT_TEXT_BYTES = 256 * 1024 * 1024

    def inspect_file(
        self,
        user_id: UserId,
        fileobj: BinaryIO,
        *,
        filename: str | None = None,
        note_type_key: str | None = None,
        delimiter: str | None = None,
        has_header: bool | None = None,
    ) -> FileInspectOut:
        """Sniff an uploaded file and return the format-specific inspection.

        The extension only produces a warning: the ZIP manifest or the text
        shape decides the format.
        """
        prefix = fileobj.read(2)
        if not prefix:
            raise ImportValidationError("the file is empty")
        extension = Path(filename or "").suffix.lower()
        if prefix == b"PK":
            fileobj.seek(0)
            return self._inspect_zip(user_id, fileobj, extension)
        data = prefix + fileobj.read(self._MAX_INSPECT_TEXT_BYTES + 1)
        if len(data) > self._MAX_INSPECT_TEXT_BYTES:
            raise ImportValidationError(
                "the file is too large to inspect; import it directly instead"
            )
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ImportValidationError(
                "the file is not UTF-8 text; archives must be .fsz, .fszd, "
                "or .fszc"
            ) from exc
        if text.lstrip().startswith("{"):
            out = self.inspect_import(
                user_id,
                content=text,
                note_type_key=note_type_key,
                delimiter=delimiter,
                has_header=has_header,
            )
            self._warn_extension(out, extension, "json")
            return out
        out = self.inspect_import(
            user_id,
            content=text,
            note_type_key=note_type_key,
            delimiter=delimiter,
            has_header=has_header,
        )
        self._warn_extension(out, extension, "csv")
        return out

    def _inspect_zip(
        self, user_id: UserId, fileobj: BinaryIO, extension: str
    ) -> FileInspectOut:
        def fail(message: str) -> Exception:
            return ImportValidationError(message)

        archive, _size = zip_guard.open_zip(
            fileobj,
            size_limit=fmt.MAX_ARCHIVE_BYTES,
            fail=fail,
        )
        try:
            infos = zip_guard.collect_entries(
                archive,
                max_entries=fmt.MAX_ARCHIVE_ENTRIES,
                max_uncompressed=fmt.MAX_ARCHIVE_UNCOMPRESSED_BYTES,
                max_ratio=fmt.MAX_COMPRESSION_RATIO,
                fail=fail,
            )
            root = zip_guard.root_prefix(infos, fail=fail)
            info = infos.get(f"{root}manifest.json")
            if info is None:
                raise ImportValidationError(
                    "The archive has no manifest.json."
                )
            try:
                payload = zip_guard.read_json(
                    archive, info, fmt.MAX_MANIFEST_BYTES
                )
            except ValueError as exc:
                raise ImportValidationError(
                    f"The archive could not be read: {exc}"
                ) from exc
        finally:
            archive.close()
        if not isinstance(payload, dict):
            raise ImportValidationError(
                "The archive manifest must be a JSON object."
            )
        fileobj.seek(0)
        archive_format = payload.get("format")
        if archive_format == FSZC_FORMAT:
            container_out = self.inspect_fszc(user_id, fileobj)
            self._warn_extension(container_out, extension, "fszc")
            return container_out
        if archive_format == ARCHIVE_FORMAT:
            kind = payload.get("kind", "collection")
            if kind == "collection":
                collection_out = archive_inspect_out(
                    self.inspect_fsz(
                        user_id,
                        fileobj,
                        expected_kind="collection",
                    )
                )
                self._warn_extension(collection_out, extension, "fsz")
                return collection_out
            deck_out = archive_inspect_out(
                self.inspect_fszd(user_id, fileobj),
                format="fszd",
            )
            self._warn_extension(deck_out, extension, "fszd")
            return deck_out
        raise ImportValidationError(
            f"unsupported archive format {archive_format!r}"
        )

    def _warn_extension(
        self, out: Any, extension: str, detected: str
    ) -> None:
        if not extension or extension in self._EXTENSIONS[detected]:
            return
        warnings = getattr(out, "warnings", None)
        if warnings is None:
            return
        warnings.append(
            f"The file extension {extension!r} does not match the "
            f"{detected} content; the file will be handled as {detected}."
        )

    # -- import reports -----------------------------------------------------

    def store_report(
        self,
        user_id: UserId,
        report: ImportReport,
        *,
        format: str,
    ) -> str:
        return self._reports.store(user_id, report, format=format)

    def get_report(
        self, user_id: UserId, report_id: str
    ) -> StoredImportReport:
        entry = self._reports.get(user_id, report_id)
        if entry is None:
            raise ImportProgressNotFound(
                "the import report id is unknown or expired"
            )
        return entry

    def report_log_csv(self, user_id: UserId, report_id: str) -> str:
        log = self._reports.log_csv(user_id, report_id)
        if log is None:
            raise ImportProgressNotFound(
                "the import report id is unknown or expired"
            )
        return log

    # -- staged split-set import -------------------------------------------

    def begin_set_import(
        self,
        user_id: UserId,
        fileobj: BinaryIO,
        filename: str | None,
    ) -> SetBegin:
        return self._set_imports.begin(user_id, fileobj, filename)

    def add_set_part(
        self,
        user_id: UserId,
        set_id: str,
        fileobj: BinaryIO,
        filename: str | None,
    ) -> SetState:
        return self._set_imports.add_part(user_id, set_id, fileobj, filename)

    def set_import_state(self, user_id: UserId, set_id: str) -> SetState:
        return self._set_imports.state(user_id, set_id)

    def delete_set_import(self, user_id: UserId, set_id: str) -> None:
        self._set_imports.delete(user_id, set_id)

    def commit_set_import(
        self,
        user_id: UserId,
        set_id: str,
        *,
        options: str,
        progress_id: str | None = None,
    ) -> tuple[str, ImportReport, dict[str, int]]:
        set_format, combined = self._set_imports.combined(user_id, set_id)
        if set_format == "fszc":
            parsed = FszcImportOptionsSchema.model_validate_json(options)
            reporter = (
                self._progress.begin(
                    user_id, progress_id, stages=FSZC_IMPORT_STAGES
                )
                if progress_id is not None
                else None
            )
            try:
                report, counts, _key = import_container(
                    combined,
                    content_service=self._content,
                    media_service=self._media,
                    user_id=user_id,
                    options=NoteImportOptions(
                        note_type_key=parsed.note_type or "",
                        deck_id=parsed.deck_id,
                        deck_path=parsed.deck_path,
                        existing_notes=parsed.existing_notes,
                        match_scope=parsed.match_scope,
                        tag_all=tuple(parsed.tag_all),
                        tag_updated=tuple(parsed.tag_updated),
                        default_retention=parsed.default_retention,
                        source_default=parsed.source,
                        replace_existing_source=(
                            parsed.replace_existing_source
                        ),
                        single_transaction=True,
                    ),
                    progress=reporter,
                )
            except Exception:
                if reporter is not None:
                    reporter.fail("The set import failed.")
                raise
            if reporter is not None:
                reporter.finish()
        else:
            parsed_archive = FszImportOptionsSchema.model_validate_json(
                options
            )
            resolved, report, counts = self.import_fsz(
                user_id,
                combined,
                mode=parsed_archive.mode,
                existing_notes=parsed_archive.existing_notes,
                match_scope=parsed_archive.match_scope,
                tag_all=tuple(parsed_archive.tag_all),
                tag_updated=tuple(parsed_archive.tag_updated),
                progress_id=progress_id,
                include_learning_progress=(
                    parsed_archive.include_learning_progress
                ),
                notes_update=parsed_archive.notes_update,
                note_types_update=parsed_archive.note_types_update,
                expected_kind="deck",
            )
            set_format = "fszd"
        self._set_imports.delete(user_id, set_id)
        return set_format, report, counts

    def import_fsz(
        self,
        user_id: UserId,
        fileobj: BinaryIO,
        *,
        mode: str,
        existing_notes: str,
        match_scope: str,
        tag_all: tuple[str, ...],
        tag_updated: tuple[str, ...],
        progress_id: str | None = None,
        expected_kind: str | None = None,
        include_learning_progress: bool = True,
        notes_update: str | None = None,
        note_types_update: str = "newer",
    ) -> tuple[str, ImportReport, dict[str, int]]:
        reporter = (
            self._progress.begin(
                user_id, progress_id, stages=FSZ_IMPORT_STAGES
            )
            if progress_id is not None
            else None
        )
        loaded = None
        resolved = mode
        try:
            loaded = load_archive(fileobj)
            _require_archive_kind(loaded.manifest, expected_kind)
            if resolved == "auto":
                with self._session_factory() as session:
                    resolved = (
                        "restore"
                        if library_is_empty(session, user_id)
                        else "merge"
                    )
            if resolved == "restore":
                report, counts = restore_archive(
                    self._session_factory,
                    self._content,
                    self._media,
                    user_id,
                    loaded,
                    reporter=reporter,
                    include_learning_progress=include_learning_progress,
                    target_default_preset_id=self._target_default_preset(
                        user_id
                    ),
                    note_types_update=note_types_update,
                )
            else:
                report, counts = merge_archive(
                    self._session_factory,
                    self._content,
                    self._media,
                    user_id,
                    loaded,
                    existing_notes=existing_notes,
                    match_scope=match_scope,
                    tag_all=tag_all,
                    tag_updated=tag_updated,
                    reporter=reporter,
                    notes_update=notes_update,
                    note_types_update=note_types_update,
                )
        except ArchiveCancelled:
            if reporter is not None:
                reporter.finish()
            return resolved, ImportReport(cancelled=True), {}
        except Exception:
            if reporter is not None:
                reporter.fail("The import failed.")
            raise
        finally:
            if loaded is not None:
                loaded.close()
        if reporter is not None:
            reporter.finish()
        bump_retrieval_generation()
        return resolved, report, counts

    def import_fszd(
        self,
        user_id: UserId,
        fileobj: BinaryIO,
        *,
        mode: str,
        existing_notes: str,
        match_scope: str,
        tag_all: tuple[str, ...],
        tag_updated: tuple[str, ...],
        progress_id: str | None = None,
        include_learning_progress: bool = True,
        notes_update: str | None = None,
        note_types_update: str = "newer",
    ) -> tuple[str, ImportReport, dict[str, int]]:
        return self.import_fsz(
            user_id,
            fileobj,
            mode=mode,
            existing_notes=existing_notes,
            match_scope=match_scope,
            tag_all=tag_all,
            tag_updated=tag_updated,
            progress_id=progress_id,
            include_learning_progress=include_learning_progress,
            notes_update=notes_update,
            note_types_update=note_types_update,
            expected_kind="deck",
        )

    def _target_default_preset(self, user_id: UserId) -> UUID | None:
        try:
            return self._content.default_preset_id(user_id)
        except Exception:  # noqa: BLE001 - empty library fallback
            return None

    def fsz_progress(
        self, user_id: UserId, progress_id: str
    ) -> ProgressSnapshot:
        snapshot = self._progress.snapshot(user_id, progress_id)
        if snapshot is None:
            raise ImportProgressNotFound(
                "the archive progress id is unknown or expired"
            )
        return snapshot

    def cancel_fsz(
        self, user_id: UserId, progress_id: str
    ) -> ProgressSnapshot:
        snapshot = self._progress.cancel(user_id, progress_id)
        if snapshot is None:
            raise ImportProgressNotFound(
                "the archive progress id is unknown or expired"
            )
        return snapshot

    def inspect_note_type_import(
        self,
        user_id: UserId,
        *,
        content: str,
    ) -> NoteTypeImportInspectOut:
        payload = parse_note_type_document(content)
        try:
            parsed = decode_note_type_document(payload)
        except ImportValidationError as exc:
            return _invalid_note_type_preview(payload, str(exc))

        warnings = list(parsed.warnings)
        errors: list[NoteTypeImportIssueOut] = []
        definition = parsed.definition
        try:
            definition, validation_warnings = (
                self._content.validate_note_type_definition(definition)
            )
            warnings.extend(validation_warnings)
        except InvalidNoteType as exc:
            errors.append(
                NoteTypeImportIssueOut(
                    code="invalid_note_type",
                    message=str(exc),
                )
            )
        warnings.append(
            "A note type file carries no notes, cards, decks, media, or "
            "review history."
        )
        # Hidden tombstones are included so the preview proposes the same
        # "(imported)" suffix the import would use instead of stopping.
        taken = {
            note_type.name
            for note_type in self._content.list_note_types(
                user_id, include_hidden=True
            )
        }
        return _note_type_preview(
            definition,
            exported_at=parsed.exported_at,
            source_kind=parsed.source_kind,
            source_key=parsed.source_key,
            proposed_name=suffixed_note_type_name(definition.name, taken),
            warnings=warnings,
            errors=errors,
        )

    def import_note_type(
        self,
        user_id: UserId,
        *,
        content: str,
        name: str | None = None,
    ) -> NoteType:
        payload = parse_note_type_document(content)
        parsed = decode_note_type_document(payload)
        try:
            return self._content.create_note_type_from_definition(
                user_id,
                parsed.definition,
                requested_name=name,
            )
        except InvalidNoteType as exc:
            raise ImportValidationError(str(exc)) from exc

    def _resolve_json_scope(
        self,
        user_id: UserId,
        scope: ExportScopeType,
    ) -> tuple[set[UUID] | None, set[UUID] | None, dict[str, Any]]:
        if isinstance(scope, NotesScope):
            note_ids = self._resolve_note_selection(user_id, scope)
            return note_ids, None, {"kind": "notes"}
        if isinstance(scope, SearchScope):
            rsd = scope.rsd.to_condition() if scope.rsd is not None else None
            note_ids = self._content.search_note_ids(
                user_id, scope.query, rsd=rsd
            )
            meta: dict[str, Any] = {"kind": "search", "query": scope.query}
            if scope.rsd is not None:
                meta["rsd"] = scope.rsd.model_dump(mode="json")
            return note_ids, None, meta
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
        scope: CollectionScope | DeckScope | NotesScope | SearchScope,
    ) -> tuple[set[UUID] | None, set[UUID] | None]:
        if isinstance(scope, CollectionScope):
            return None, None
        if isinstance(scope, DeckScope):
            subtree = self._content.deck_subtree_ids(user_id, scope.deck_id)
            deck_ids = (
                set(subtree) if scope.include_subdecks else {scope.deck_id}
            )
            return None, deck_ids
        if isinstance(scope, NotesScope):
            return self._resolve_note_selection(user_id, scope), None
        if isinstance(scope, SearchScope):
            rsd = scope.rsd.to_condition() if scope.rsd is not None else None
            return (
                self._content.search_note_ids(user_id, scope.query, rsd=rsd),
                None,
            )
        raise ExportScopeError("Unsupported CSV export scope.")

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
        hint = container.note_type_name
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
                f"No Multiple Choice note type matches {hint!r}; the "
                "embedded note type will be used or copied."
            )
        field_names = list(container.note_type_fields)
        return FszcInspectOut(
            format_version=FSZC_FORMAT_VERSION,
            note_type_hint=hint,
            note_type_name=hint,
            note_type_fields=field_names,
            matched_note_type_key=matches[0].key if matches else None,
            qbank_id=container.qbank_id,
            year=container.year,
            deck_path=container.deck_path,
            record_count=container.record_count,
            media_count=len(container.media),
            media_bytes=container.media_bytes,
            container_size=container.container_size,
            source=container.source,
            records_without_source=0,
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
                    source_id=None,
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
            set=split_set_out(container.split_set),
        )

    def import_fszc(
        self,
        user_id: UserId,
        fileobj: BinaryIO,
        *,
        options: FszcImportOptionsSchema,
        progress_id: str | None = None,
    ) -> tuple[ImportReport, dict[str, int]]:
        reporter = (
            self._progress.begin(
                user_id, progress_id, stages=FSZC_IMPORT_STAGES
            )
            if progress_id is not None
            else None
        )
        try:
            report, counts, _note_type_key = import_container(
                fileobj,
                content_service=self._content,
                media_service=self._media,
                user_id=user_id,
                options=NoteImportOptions(
                    note_type_key=options.note_type or "",
                    deck_id=options.deck_id,
                    deck_path=options.deck_path,
                    existing_notes=options.existing_notes,
                    match_scope=options.match_scope,
                    tag_all=tuple(options.tag_all),
                    tag_updated=tuple(options.tag_updated),
                    default_retention=options.default_retention,
                    source_default=options.source,
                    replace_existing_source=options.replace_existing_source,
                ),
                progress=reporter,
            )
        except Exception:
            if reporter is not None:
                reporter.fail("The import failed.")
            raise
        if reporter is not None:
            reporter.finish()
        return report, counts

    def fszc_progress(
        self, user_id: UserId, progress_id: str
    ) -> ProgressSnapshot:
        snapshot = self._progress.snapshot(user_id, progress_id)
        if snapshot is None:
            raise ImportProgressNotFound(
                "the import progress id is unknown or expired"
            )
        return snapshot

    def cancel_fszc_import(
        self, user_id: UserId, progress_id: str
    ) -> ProgressSnapshot:
        snapshot = self._progress.cancel(user_id, progress_id)
        if snapshot is None:
            raise ImportProgressNotFound(
                "the import progress id is unknown or expired"
            )
        return snapshot

    def import_csv(
        self,
        user_id: UserId,
        command: CsvImportCommand,
        *,
        progress_id: str | None = None,
    ) -> ImportReport:
        reporter = (
            self._progress.begin(user_id, progress_id)
            if progress_id is not None
            else None
        )
        on_progress = (
            (lambda processed, current: reporter.advance(processed, current))
            if reporter is not None
            else None
        )
        should_cancel = (
            (lambda: reporter.cancelled) if reporter is not None else None
        )
        try:
            report = import_csv(
                self._content,
                user_id,
                command,
                on_progress=on_progress,
                should_cancel=should_cancel,
            )
        except Exception:
            if reporter is not None:
                reporter.fail("The import failed.")
            raise
        if reporter is not None:
            reporter.finish()
        bump_retrieval_generation()
        return report

    def csv_progress(
        self, user_id: UserId, progress_id: str
    ) -> ProgressSnapshot:
        snapshot = self._progress.snapshot(user_id, progress_id)
        if snapshot is None:
            raise ImportProgressNotFound(
                "the CSV progress id is unknown or expired"
            )
        return snapshot

    def cancel_csv_import(
        self, user_id: UserId, progress_id: str
    ) -> ProgressSnapshot:
        snapshot = self._progress.cancel(user_id, progress_id)
        if snapshot is None:
            raise ImportProgressNotFound(
                "the CSV progress id is unknown or expired"
            )
        return snapshot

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
