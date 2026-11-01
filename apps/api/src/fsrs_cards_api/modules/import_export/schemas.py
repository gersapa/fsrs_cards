"""Import/export request/response schemas."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class ImportJsonSchema(BaseModel):
    payload: dict[str, Any]


class CsvOptionColumnSchema(BaseModel):
    header: str = Field(min_length=1)
    is_correct: bool = False


class CsvImportSchema(BaseModel):
    content: str
    note_type: str = Field(min_length=1, max_length=40)
    deck_id: UUID
    field_mapping: dict[str, str]
    delimiter: str = Field(default=",", min_length=1, max_length=1)
    tags_column: str | None = None
    priority_column: str | None = None
    option_columns: list[CsvOptionColumnSchema] = Field(default_factory=list)


class ImportReportOut(BaseModel):
    counts: dict[str, int]


class CsvRowErrorOut(BaseModel):
    row: int
    message: str


class CsvImportReportOut(BaseModel):
    imported: int
    errors: list[CsvRowErrorOut]
