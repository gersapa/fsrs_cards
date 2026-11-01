"""Import/export endpoints."""

from __future__ import annotations

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends
from fastapi.responses import PlainTextResponse

from fsrs_cards_api.modules.import_export.csv import CsvImportCommand, CsvOptionColumn
from fsrs_cards_api.modules.import_export.schemas import (
    CsvImportReportOut,
    CsvImportSchema,
    CsvRowErrorOut,
    ImportJsonSchema,
    ImportReportOut,
)
from fsrs_cards_api.modules.import_export.service import TransferService
from fsrs_cards_api.shared.dependencies import ContextDep, LocalUserDep

router = APIRouter(prefix="/v1", tags=["transfer"])


def _service(context: ContextDep) -> TransferService:
    return context.transfer_service


ServiceDep = Annotated[TransferService, Depends(_service)]


@router.get("/export/json")
def export_json(user: LocalUserDep, service: ServiceDep) -> dict[str, Any]:
    return service.export_json(user)


@router.post("/import/json", response_model=ImportReportOut)
def import_json(
    payload: ImportJsonSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> ImportReportOut:
    return ImportReportOut(counts=service.import_json(user, payload.payload))


@router.get("/export/csv", response_class=PlainTextResponse)
def export_csv(
    user: LocalUserDep,
    service: ServiceDep,
    deck_id: UUID | None = None,
    delimiter: str = ",",
) -> PlainTextResponse:
    content = service.export_csv(
        user,
        deck_id=deck_id,
        delimiter=delimiter,
    )
    media = "text/tab-separated-values" if delimiter == "\t" else "text/csv"
    return PlainTextResponse(content=content, media_type=media)


@router.post("/import/csv", response_model=CsvImportReportOut)
def import_csv(
    payload: CsvImportSchema,
    user: LocalUserDep,
    service: ServiceDep,
) -> CsvImportReportOut:
    report = service.import_csv(
        user,
        CsvImportCommand(
            content=payload.content,
            note_type=payload.note_type,
            deck_id=payload.deck_id,
            field_mapping=dict(payload.field_mapping),
            delimiter=payload.delimiter,
            tags_column=payload.tags_column,
            priority_column=payload.priority_column,
            option_columns=tuple(
                CsvOptionColumn(
                    header=column.header,
                    is_correct=column.is_correct,
                )
                for column in payload.option_columns
            ),
        ),
    )
    return CsvImportReportOut(
        imported=report.imported,
        errors=[
            CsvRowErrorOut(row=error.row, message=error.message)
            for error in report.errors
        ],
    )
