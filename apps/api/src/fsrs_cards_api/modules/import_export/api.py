"""Import/export endpoints."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Path, UploadFile, status
from fastapi.responses import PlainTextResponse, StreamingResponse

from fsrs_cards_api.modules.content.importance import validate_tier
from fsrs_cards_api.modules.content.schemas import NoteTypeOut, note_type_out
from fsrs_cards_api.modules.import_export.archive_import import ArchiveInspection
from fsrs_cards_api.modules.import_export.csv import (
    CsvImportCommand,
    CsvOptionColumn,
)
from fsrs_cards_api.modules.import_export.inspect import split_set_out
from fsrs_cards_api.modules.import_export.notes import ImportIssue, ImportReport
from fsrs_cards_api.modules.import_export.progress import ProgressSnapshot
from fsrs_cards_api.modules.import_export.reports import (
    StoredImportReport,
    group_action_counts,
)
from fsrs_cards_api.modules.import_export.schemas import (
    CardsTableRequest,
    CsvImportSchema,
    ExportCsvRequest,
    ExportJsonRequest,
    FileInspectOut,
    FszcExportRequest,
    FszcExportSummaryOut,
    FszcExportSummaryRequest,
    FszcImportOptionsSchema,
    FszcInspectOut,
    FszcProgressOut,
    FszdExportRequest,
    FszExportRequest,
    FszImportOptionsSchema,
    FszInspectOut,
    FszSectionOut,
    FszSummaryOut,
    ImportDetailOut,
    ImportGroupOut,
    ImportGroupsOut,
    ImportInspectOut,
    ImportInspectSchema,
    ImportIssueOut,
    ImportReportOut,
    InspectNotePreviewOut,
    LibraryJsonImportSchema,
    NotesTableRequest,
    NoteTypeDocumentOut,
    NoteTypeImportInspectOut,
    NoteTypeImportInspectSchema,
    NoteTypeImportSchema,
    SetBeginOut,
    SetStagedOut,
    SplitSetPartOut,
    TableSummaryOut,
)
from fsrs_cards_api.modules.import_export.service import TransferService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1", tags=["transfer"])


def _service(context: ContextDep) -> TransferService:
    return context.transfer_service


ServiceDep = Annotated[TransferService, Depends(_service)]


def _issue(issue: ImportIssue) -> ImportIssueOut:
    return ImportIssueOut(
        code=issue.code,
        message=issue.message,
        row=issue.row,
        column=issue.column,
        field=issue.field,
    )


def _detail(detail: Any) -> ImportDetailOut:
    return ImportDetailOut(
        row=detail.row,
        action=detail.action,
        note_id=detail.note_id,
        guid=detail.guid,
        note_type=detail.note_type,
        deck=detail.deck,
        code=detail.code,
        message=detail.message,
    )


def _groups(entry: StoredImportReport) -> ImportGroupsOut:
    counts = group_action_counts(entry.report)
    groups: dict[str, ImportGroupOut] = {}
    for action in ("new", "updated", "skipped", "failed"):
        note_ids = entry.note_ids(action)
        details = entry.details_for(action)
        groups[action] = ImportGroupOut(
            count=counts.get(action, 0),
            note_ids=note_ids[:200],
            note_ids_total=len(note_ids),
            details=[_detail(item) for item in details[:200]],
        )
    return ImportGroupsOut(**groups)


def _report(
    format: str,
    report: ImportReport,
    *,
    mode: str | None = None,
    counts: dict[str, int] | None = None,
    report_id: str | None = None,
    rolled_back: bool = False,
    groups: ImportGroupsOut | None = None,
) -> ImportReportOut:
    return ImportReportOut(
        format=format,  # type: ignore[arg-type]
        mode=mode,
        report_id=report_id,
        added=report.added,
        updated=report.updated,
        unchanged=report.unchanged,
        ignored=report.ignored,
        skipped=report.skipped,
        total_rows=report.total_rows,
        cancelled=report.cancelled,
        rolled_back=rolled_back,
        counts=counts
        or {
            "notes": report.added + report.updated,
            "cards": report.cards_added,
            **(
                {"importance_reset": report.importance_reset}
                if report.importance_reset
                else {}
            ),
        },
        errors=[_issue(item) for item in report.errors[:100]],
        errors_total=report.errors_total,
        errors_truncated=report.errors_truncated,
        warnings=[_issue(item) for item in report.warnings[:100]],
        details=[_detail(detail) for detail in report.details[:200]],
        groups=groups,
    )


def _stored(
    service: TransferService,
    user: Any,
    report: ImportReport,
    *,
    format: str,
    mode: str | None = None,
    counts: dict[str, int] | None = None,
) -> ImportReportOut:
    report_id = service.store_report(user, report, format=format)
    entry = service.get_report(user, report_id)
    return _report(
        format,
        report,
        mode=mode,
        counts=counts,
        report_id=report_id,
        rolled_back=report.cancelled,
        groups=_groups(entry),
    )


@router.get("/export/json")
def export_json(user: LocalUserDep, service: ServiceDep) -> dict[str, Any]:
    return service.export_json(user)


@router.post("/export/json")
def export_json_scoped(
    payload: ExportJsonRequest,
    user: LocalUserDep,
    service: ServiceDep,
) -> dict[str, Any]:
    return service.export_json(user, scope=payload.scope)


@router.post("/export/csv", response_class=PlainTextResponse)
def export_csv_scoped(
    payload: ExportCsvRequest,
    user: LocalUserDep,
    service: ServiceDep,
) -> PlainTextResponse:
    content = service.export_csv(
        user,
        scope=payload.scope,
        note_type=payload.note_type,
        delimiter=payload.delimiter,
        format=payload.format,
        include_guid=payload.include_guid,
    )
    return PlainTextResponse(
        content=content,
        media_type=_table_media(payload.delimiter),
    )


def _table_media(delimiter: str) -> str:
    return (
        "text/tab-separated-values"
        if delimiter == "\t"
        else "text/plain"
    )


@router.post("/export/notes-table", response_class=PlainTextResponse)
def export_notes_table(
    payload: NotesTableRequest,
    user: LocalUserDep,
    service: ServiceDep,
) -> PlainTextResponse:
    result = service.export_notes_table(
        user,
        scope=payload.scope,
        note_type=payload.note_type,
        delimiter=payload.delimiter,
        html=payload.html,
        include_note_type=payload.include_note_type,
        include_deck=payload.include_deck,
        include_tags=payload.include_tags,
        include_guid=payload.include_guid,
        include_importance=payload.include_importance,
        include_retention=payload.include_retention,
    )
    return PlainTextResponse(
        content=result.content,
        media_type=_table_media(payload.delimiter),
        headers={
            "X-Export-Rows": str(result.rows),
            "X-Export-Columns": str(result.columns),
        },
    )


@router.post(
    "/export/notes-table/summary", response_model=TableSummaryOut
)
def notes_table_summary(
    payload: NotesTableRequest,
    user: LocalUserDep,
    service: ServiceDep,
) -> TableSummaryOut:
    result = service.export_notes_table(
        user,
        scope=payload.scope,
        note_type=payload.note_type,
        include_note_type=payload.include_note_type,
        include_deck=payload.include_deck,
        include_tags=payload.include_tags,
        include_guid=payload.include_guid,
        include_importance=payload.include_importance,
        include_retention=payload.include_retention,
    )
    return TableSummaryOut(rows=result.rows, columns=result.columns)


@router.post("/export/cards-table", response_class=PlainTextResponse)
def export_cards_table(
    payload: CardsTableRequest,
    user: LocalUserDep,
    service: ServiceDep,
) -> PlainTextResponse:
    result = service.export_cards_table(
        user,
        scope=payload.scope,
        delimiter=payload.delimiter,
        html=payload.html,
    )
    return PlainTextResponse(
        content=result.content,
        media_type=_table_media(payload.delimiter),
        headers={
            "X-Export-Rows": str(result.rows),
            "X-Export-Columns": str(result.columns),
        },
    )


@router.post(
    "/export/cards-table/summary", response_model=TableSummaryOut
)
def cards_table_summary(
    payload: CardsTableRequest,
    user: LocalUserDep,
    service: ServiceDep,
) -> TableSummaryOut:
    result = service.export_cards_table(
        user,
        scope=payload.scope,
        delimiter=payload.delimiter,
        html=payload.html,
    )
    return TableSummaryOut(rows=result.rows, columns=result.columns)


@router.post("/import/inspect", response_model=ImportInspectOut)
def inspect_import(
    payload: ImportInspectSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> ImportInspectOut:
    return service.inspect_import(
        user,
        content=payload.content,
        note_type_key=payload.note_type,
        delimiter=payload.delimiter,
        has_header=payload.has_header,
    )


@router.post("/import/inspect/file", response_model=FileInspectOut)
def inspect_import_file(
    user: LocalUserDep,
    service: ServiceDep,
    file: Annotated[UploadFile, File(description="Import file")],
    note_type: Annotated[str | None, Form(max_length=40)] = None,
    delimiter: Annotated[str | None, Form(max_length=1)] = None,
    has_header: Annotated[bool | None, Form()] = None,
) -> FileInspectOut:
    return service.inspect_file(
        user,
        file.file,
        filename=file.filename,
        note_type_key=note_type,
        delimiter=delimiter,
        has_header=has_header,
    )


@router.get("/import/reports/{report_id}", response_model=ImportReportOut)
def get_import_report(
    user: LocalUserDep,
    service: ServiceDep,
    report_id: str,
) -> ImportReportOut:
    entry = service.get_report(user, report_id)
    return _report(
        entry.format,
        entry.report,
        report_id=report_id,
        rolled_back=entry.report.cancelled,
        groups=_groups(entry),
    )


@router.get(
    "/import/reports/{report_id}/log.csv",
    response_class=PlainTextResponse,
)
def get_import_report_log(
    user: LocalUserDep,
    service: ServiceDep,
    report_id: str,
) -> PlainTextResponse:
    return PlainTextResponse(
        service.report_log_csv(user, report_id),
        media_type="text/csv",
    )


@router.post("/import/csv", response_model=ImportReportOut)
def import_csv(
    payload: CsvImportSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> ImportReportOut:
    report = service.import_csv(
        user,
        CsvImportCommand(
            content=payload.content,
            note_type=payload.note_type,
            deck_id=payload.deck_id,
            deck_path=payload.deck_path,
            create_missing_decks=payload.create_missing_decks,
            field_columns=tuple(payload.field_columns),
            delimiter=payload.delimiter,
            has_header=payload.has_header,
            first_row_header=payload.first_row_header,
            guid_column=payload.guid_column,
            tags_column=payload.tags_column,
            importance_column=payload.importance_column,
            retention_column=payload.retention_column,
            notetype_column=payload.notetype_column,
            deck_column=payload.deck_column,
            html=payload.html,
            option_columns=tuple(
                CsvOptionColumn(
                    column=column.column,
                    is_correct=column.is_correct,
                )
                for column in payload.option_columns
            ),
            existing_notes=payload.existing_notes,
            match_scope=payload.match_scope,
            tag_all=tuple(payload.tag_all),
            tag_updated=tuple(payload.tag_updated),
            default_importance=validate_tier(payload.default_importance),
            default_retention=payload.default_retention,
            single_transaction=payload.single_transaction,
        ),
        progress_id=payload.progress_id,
    )
    return _stored(service, user, report, format="csv")


@router.get("/import/csv/progress/{progress_id}", response_model=FszcProgressOut)
def csv_progress(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.csv_progress(user, progress_id))


@router.post(
    "/import/csv/progress/{progress_id}/cancel",
    response_model=FszcProgressOut,
)
def cancel_csv_progress(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.cancel_csv_import(user, progress_id))


@router.post("/import/fszc/inspect", response_model=FszcInspectOut)
def inspect_fszc(
    user: LocalUserDep,
    service: ServiceDep,
    file: Annotated[UploadFile, File(description="FSZC container")],
) -> FszcInspectOut:
    return service.inspect_fszc(user, file.file)


@router.post("/import/fszc", response_model=ImportReportOut)
def import_fszc(
    user: LocalUserDep,
    service: ServiceDep,
    file: Annotated[UploadFile, File(description="FSZC container")],
    options: Annotated[str, Form(description="JSON import options")],
    progress_id: Annotated[str | None, Form(max_length=64)] = None,
) -> ImportReportOut:
    parsed = FszcImportOptionsSchema.model_validate_json(options)
    report, counts = service.import_fszc(
        user, file.file, options=parsed, progress_id=progress_id
    )
    return _stored(service, user, report, format="fszc", counts=counts)


ProgressId = Annotated[
    str, Path(pattern=r"^[A-Za-z0-9_-]{8,64}$", description="Import progress id")
]


def _progress(snapshot: ProgressSnapshot) -> FszcProgressOut:
    return FszcProgressOut(
        phase=snapshot.phase,  # type: ignore[arg-type]
        processed=snapshot.processed,
        total=snapshot.total,
        current=snapshot.current,
        done=snapshot.done,
        cancelled=snapshot.cancelled,
        message=snapshot.message,
        stage=snapshot.stage,
        stage_index=snapshot.stage_index,
        stage_count=snapshot.stage_count,
        unit=snapshot.unit,
        overall_processed=snapshot.overall_processed,
        overall_unit=snapshot.overall_unit,
    )


@router.get(
    "/import/fszc/progress/{progress_id}", response_model=FszcProgressOut
)
def fszc_progress(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.fszc_progress(user, progress_id))


@router.post(
    "/import/fszc/progress/{progress_id}/cancel",
    response_model=FszcProgressOut,
)
def cancel_fszc_progress(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.cancel_fszc_import(user, progress_id))


@router.post("/import/library-json", response_model=ImportReportOut)
def import_library_json(
    payload: LibraryJsonImportSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> ImportReportOut:
    mode, report, counts = service.import_library_json(
        user,
        content=payload.content,
        mode=payload.mode,
        existing_notes=payload.existing_notes,
        match_scope=payload.match_scope,
        tag_all=tuple(payload.tag_all),
        tag_updated=tuple(payload.tag_updated),
    )
    return _stored(
        service, user, report, format="library-json", mode=mode, counts=counts
    )


@router.get("/export/note-type", response_model=NoteTypeDocumentOut)
def export_note_type(
    user: LocalUserDep,
    service: ServiceDep,
    note_type_id: UUID,
) -> NoteTypeDocumentOut:
    return service.export_note_type(user, note_type_id)


@router.post(
    "/import/note-type/inspect",
    response_model=NoteTypeImportInspectOut,
)
def inspect_note_type_import(
    payload: NoteTypeImportInspectSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> NoteTypeImportInspectOut:
    return service.inspect_note_type_import(user, content=payload.content)


@router.post(
    "/import/note-type",
    response_model=NoteTypeOut,
    status_code=status.HTTP_201_CREATED,
)
def import_note_type(
    payload: NoteTypeImportSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> NoteTypeOut:
    note_type = service.import_note_type(
        user,
        content=payload.content,
        name=payload.name,
    )
    return note_type_out(note_type)


# -- full collection archive (.fsz) ------------------------------------------


@router.get("/export/fsz/summary", response_model=FszSummaryOut)
def fsz_summary(
    user: LocalUserDep,
    service: ServiceDep,
    mode: str = "full",
) -> FszSummaryOut:
    return FszSummaryOut(**service.fsz_summary(user, mode=mode))


@router.post("/export/fsz")
def export_fsz(
    payload: FszExportRequest,
    user: LocalUserDep,
    service: ServiceDep,
) -> StreamingResponse:
    bundle = service.export_fsz(
        user,
        mode=payload.mode,
        include_media=payload.include_media,
        include_presets=payload.include_presets,
        progress_id=payload.progress_id,
    )

    def chunks() -> Iterator[bytes]:
        try:
            while True:
                chunk = bundle.fileobj.read(1024 * 1024)
                if not chunk:
                    break
                yield chunk
        finally:
            bundle.close()

    return StreamingResponse(
        chunks(),
        media_type="application/zip",
        headers={
            "Content-Disposition": (
                f'attachment; filename="{bundle.filename}"'
            ),
            "Content-Length": str(bundle.size),
            "X-Fsz-Mode": payload.mode,
            "X-Fsz-Media": "included" if bundle.media_included else "excluded",
            "X-Fsz-Media-Count": str(bundle.media_count),
        },
    )


@router.get(
    "/export/fsz/progress/{progress_id}", response_model=FszcProgressOut
)
def export_fsz_progress(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.fsz_progress(user, progress_id))


@router.post(
    "/export/fsz/progress/{progress_id}/cancel",
    response_model=FszcProgressOut,
)
def cancel_export_fsz(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.cancel_fsz(user, progress_id))


def _archive_inspect_out(
    inspection: ArchiveInspection,
    *,
    format: str = "fsz",
) -> FszInspectOut:
    manifest = inspection.manifest
    return FszInspectOut(
        format=format,  # type: ignore[arg-type]
        format_version=manifest.format_version,
        schema_version=manifest.schema_version,
        exported_at=manifest.exported_at,
        mode=manifest.mode,
        kind=manifest.kind,  # type: ignore[arg-type]
        scope=dict(manifest.scope) if manifest.scope is not None else None,
        counts=dict(manifest.counts),
        media_included=manifest.media_included,
        media_count=inspection.media_count,
        media_bytes=inspection.media_bytes,
        container_size=inspection.container_size,
        can_restore=inspection.can_restore,
        sections=[
            FszSectionOut(
                name=meta.name,
                part=meta.part,
                parts=meta.parts,
                records=meta.records,
                bytes=meta.bytes,
            )
            for meta in inspection.sections
        ],
        notes_preview=[
            InspectNotePreviewOut(
                note_type=item.get("note_type"),
                deck=item.get("deck"),
                first_field=item.get("first_field", ""),
                tags=list(item.get("tags") or []),
            )
            for item in inspection.notes_preview
        ],
        warnings=list(inspection.warnings),
        set=split_set_out(manifest.split_set),
    )


@router.post("/import/fsz/inspect", response_model=FszInspectOut)
def inspect_fsz(
    user: LocalUserDep,
    service: ServiceDep,
    file: Annotated[UploadFile, File(description="FSZ archive")],
) -> FszInspectOut:
    return _archive_inspect_out(
        service.inspect_fsz(
            user,
            file.file,
            expected_kind="collection",
        )
    )


@router.post("/import/fsz", response_model=ImportReportOut)
def import_fsz(
    user: LocalUserDep,
    service: ServiceDep,
    file: Annotated[UploadFile, File(description="FSZ archive")],
    options: Annotated[str, Form(description="JSON import options")],
    progress_id: Annotated[str | None, Form(max_length=64)] = None,
) -> ImportReportOut:
    parsed = FszImportOptionsSchema.model_validate_json(options)
    mode, report, counts = service.import_fsz(
        user,
        file.file,
        mode=parsed.mode,
        existing_notes=parsed.existing_notes,
        match_scope=parsed.match_scope,
        tag_all=tuple(parsed.tag_all),
        tag_updated=tuple(parsed.tag_updated),
        progress_id=progress_id,
        expected_kind="collection",
        include_learning_progress=parsed.include_learning_progress,
        notes_update=parsed.notes_update,
        note_types_update=parsed.note_types_update,
    )
    return _stored(service, user, report, format="fsz", mode=mode, counts=counts)


@router.get(
    "/import/fsz/progress/{progress_id}", response_model=FszcProgressOut
)
def import_fsz_progress(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.fsz_progress(user, progress_id))


@router.post(
    "/import/fsz/progress/{progress_id}/cancel",
    response_model=FszcProgressOut,
)
def cancel_import_fsz(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.cancel_fsz(user, progress_id))


# -- deck/subdeck archive (.fszd) --------------------------------------------


@router.post("/export/fszd")
def export_fszd(
    payload: FszdExportRequest,
    user: LocalUserDep,
    service: ServiceDep,
) -> StreamingResponse:
    bundle = service.export_fszd(
        user,
        scope=payload.scope,
        mode=payload.mode,
        include_media=payload.include_media,
        include_presets=payload.include_presets,
        progress_id=payload.progress_id,
    )

    def chunks() -> Iterator[bytes]:
        try:
            while True:
                chunk = bundle.fileobj.read(1024 * 1024)
                if not chunk:
                    break
                yield chunk
        finally:
            bundle.close()

    return StreamingResponse(
        chunks(),
        media_type="application/zip",
        headers={
            "Content-Disposition": (
                f'attachment; filename="{bundle.filename}"'
            ),
            "Content-Length": str(bundle.size),
            "X-Fsz-Mode": payload.mode,
            "X-Fsz-Media": "included" if bundle.media_included else "excluded",
            "X-Fsz-Media-Count": str(bundle.media_count),
        },
    )


@router.get(
    "/export/fszd/progress/{progress_id}", response_model=FszcProgressOut
)
def export_fszd_progress(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.fsz_progress(user, progress_id))


@router.post(
    "/export/fszd/progress/{progress_id}/cancel",
    response_model=FszcProgressOut,
)
def cancel_export_fszd(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.cancel_fsz(user, progress_id))


# -- UWorld container (.fszc) export -----------------------------------------


@router.post("/export/fszc/summary", response_model=FszcExportSummaryOut)
def fszc_export_summary(
    payload: FszcExportSummaryRequest,
    user: LocalUserDep,
    service: ServiceDep,
) -> FszcExportSummaryOut:
    return FszcExportSummaryOut(
        **service.export_fszc_summary(user, scope=payload.scope)
    )


@router.post("/export/fszc")
def export_fszc(
    payload: FszcExportRequest,
    user: LocalUserDep,
    service: ServiceDep,
) -> StreamingResponse:
    bundle = service.export_fszc(
        user,
        scope=payload.scope,
        qbank_id=payload.qbank_id,
        year=payload.year,
        deck_path=payload.deck_path,
        include_media=payload.include_media,
        progress_id=payload.progress_id,
    )

    def chunks() -> Iterator[bytes]:
        try:
            while True:
                chunk = bundle.fileobj.read(1024 * 1024)
                if not chunk:
                    break
                yield chunk
        finally:
            bundle.close()

    return StreamingResponse(
        chunks(),
        media_type="application/zip",
        headers={
            "Content-Disposition": (
                f'attachment; filename="{bundle.filename}"'
            ),
            "Content-Length": str(bundle.size),
            "X-Fszc-Media": (
                "included" if bundle.media_included else "excluded"
            ),
            "X-Fszc-Media-Count": str(bundle.media_count),
        },
    )


@router.get(
    "/export/fszc/progress/{progress_id}", response_model=FszcProgressOut
)
def export_fszc_progress(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.fsz_progress(user, progress_id))


@router.post(
    "/export/fszc/progress/{progress_id}/cancel",
    response_model=FszcProgressOut,
)
def cancel_fszc_export(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.cancel_fsz(user, progress_id))


@router.post("/import/fszd/inspect", response_model=FszInspectOut)
def inspect_fszd(
    user: LocalUserDep,
    service: ServiceDep,
    file: Annotated[UploadFile, File(description="FSZD archive")],
) -> FszInspectOut:
    return _archive_inspect_out(
        service.inspect_fszd(user, file.file),
        format="fszd",
    )


@router.post("/import/fszd", response_model=ImportReportOut)
def import_fszd(
    user: LocalUserDep,
    service: ServiceDep,
    file: Annotated[UploadFile, File(description="FSZD archive")],
    options: Annotated[str, Form(description="JSON import options")],
    progress_id: Annotated[str | None, Form(max_length=64)] = None,
) -> ImportReportOut:
    parsed = FszImportOptionsSchema.model_validate_json(options)
    mode, report, counts = service.import_fszd(
        user,
        file.file,
        mode=parsed.mode,
        existing_notes=parsed.existing_notes,
        match_scope=parsed.match_scope,
        tag_all=tuple(parsed.tag_all),
        tag_updated=tuple(parsed.tag_updated),
        progress_id=progress_id,
        include_learning_progress=parsed.include_learning_progress,
        notes_update=parsed.notes_update,
        note_types_update=parsed.note_types_update,
    )
    return _stored(service, user, report, format="fszd", mode=mode, counts=counts)


@router.get(
    "/import/fszd/progress/{progress_id}", response_model=FszcProgressOut
)
def import_fszd_progress(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.fsz_progress(user, progress_id))


@router.post(
    "/import/fszd/progress/{progress_id}/cancel",
    response_model=FszcProgressOut,
)
def cancel_import_fszd(
    user: LocalUserDep,
    service: ServiceDep,
    progress_id: ProgressId,
) -> FszcProgressOut:
    return _progress(service.cancel_fsz(user, progress_id))


# -- staged split sets -------------------------------------------------------


def _set_parts(parts: Any) -> list[SplitSetPartOut]:
    return [
        SplitSetPartOut(
            name=entry.name,
            size=entry.size,
            sha256=entry.sha256,
            notes=entry.notes,
            cards=entry.cards,
            media_count=entry.media_count,
            media_bytes=entry.media_bytes,
        )
        for entry in parts
    ]


@router.post("/import/set/begin", response_model=SetBeginOut)
def begin_set_import(
    user: LocalUserDep,
    service: ServiceDep,
    file: Annotated[UploadFile, File(description="part01 of the set")],
) -> SetBeginOut:
    begun = service.begin_set_import(user, file.file, file.filename)
    return SetBeginOut(
        set_id=begun.set_id,
        format=begun.format,  # type: ignore[arg-type]
        part_count=begun.part_count,
        parts=_set_parts(begun.parts),
    )


@router.post("/import/set/{set_id}/parts", response_model=SetStagedOut)
def add_set_part(
    user: LocalUserDep,
    service: ServiceDep,
    set_id: str,
    file: Annotated[UploadFile, File(description="one part of the set")],
) -> SetStagedOut:
    state = service.add_set_part(user, set_id, file.file, file.filename)
    return SetStagedOut(
        set_id=state.set_id,
        staged=list(state.staged),
        missing=list(state.missing),
        complete=state.complete,
    )


@router.get("/import/set/{set_id}", response_model=SetStagedOut)
def get_set_import(
    user: LocalUserDep,
    service: ServiceDep,
    set_id: str,
) -> SetStagedOut:
    state = service.set_import_state(user, set_id)
    return SetStagedOut(
        set_id=state.set_id,
        staged=list(state.staged),
        missing=list(state.missing),
        complete=state.complete,
    )


@router.post("/import/set/{set_id}/commit", response_model=ImportReportOut)
def commit_set_import(
    user: LocalUserDep,
    service: ServiceDep,
    set_id: str,
    options: Annotated[str, Form(description="JSON import options")],
    progress_id: Annotated[str | None, Form(max_length=64)] = None,
) -> ImportReportOut:
    set_format, report, counts = service.commit_set_import(
        user,
        set_id,
        options=options,
        progress_id=progress_id,
    )
    return _stored(
        service, user, report, format=set_format, counts=counts
    )


@router.delete(
    "/import/set/{set_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_set_import(
    user: LocalUserDep,
    service: ServiceDep,
    set_id: str,
) -> None:
    service.delete_set_import(user, set_id)
