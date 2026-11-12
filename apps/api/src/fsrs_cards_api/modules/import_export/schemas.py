"""Import/export request and response schemas (import side)."""

from __future__ import annotations

from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field

ExistingNotes = Literal["update", "ignore", "duplicate"]
MatchScope = Literal["notetype", "notetype_and_deck"]
CsvExportFormat = Literal["full", "simple"]


class CollectionScope(BaseModel):
    kind: Literal["collection"]


class DeckScope(BaseModel):
    kind: Literal["deck"]
    deck_id: UUID
    include_subdecks: bool = False


class SearchScope(BaseModel):
    kind: Literal["search"]
    query: str = ""


class NotesScope(BaseModel):
    kind: Literal["notes"]
    note_guids: list[str] = Field(default_factory=list)
    note_ids: list[UUID] = Field(default_factory=list)


ExportScopeType = CollectionScope | DeckScope | SearchScope | NotesScope
CsvExportScopeType = NotesScope | SearchScope
ExportScope = Annotated[ExportScopeType, Field(discriminator="kind")]
CsvExportScope = Annotated[CsvExportScopeType, Field(discriminator="kind")]


class ExportJsonRequest(BaseModel):
    scope: ExportScope


class ExportCsvRequest(BaseModel):
    scope: CsvExportScope
    note_type: str | None = Field(default=None, max_length=40)
    delimiter: str = Field(",", min_length=1, max_length=1)
    format: CsvExportFormat = "full"


class ImportInspectSchema(BaseModel):
    content: str
    note_type: str | None = Field(default=None, max_length=40)
    delimiter: str | None = Field(default=None, min_length=1, max_length=1)
    has_header: bool | None = None


class InspectColumnOut(BaseModel):
    index: int
    label: str
    non_empty: int
    samples: list[str]


class CsvInspectOut(BaseModel):
    format: Literal["csv"] = "csv"
    delimiter: str
    delimiter_guessed: bool
    has_header: bool
    column_count: int
    columns: list[InspectColumnOut]
    preview: list[list[str]]
    data_row_count: int
    blank_row_count: int
    warnings: list[str]


class InspectNotePreviewOut(BaseModel):
    note_type: str | None = None
    deck: str | None = None
    first_field: str
    tags: list[str] = Field(default_factory=list)


class NotesJsonInspectOut(BaseModel):
    format: Literal["notes-json"] = "notes-json"
    format_version: int
    field_form: Literal["object", "array"]
    declared_fields: list[str]
    note_count: int
    notes_preview: list[InspectNotePreviewOut]
    note_type_hint: str | None = None
    deck_hint: str | None = None
    warnings: list[str] = Field(default_factory=list)


class LibraryJsonInspectOut(BaseModel):
    format: Literal["library-json"] = "library-json"
    format_version: int
    schema_version: int
    exported_at: str | None = None
    note_type_count: int
    deck_count: int
    note_count: int
    card_count: int
    review_log_count: int
    can_restore: bool
    notes_preview: list[InspectNotePreviewOut]
    warnings: list[str] = Field(default_factory=list)


ImportInspectOut = Annotated[
    CsvInspectOut | NotesJsonInspectOut | LibraryJsonInspectOut,
    Field(discriminator="format"),
]


class CsvOptionColumnSchema(BaseModel):
    column: int = Field(ge=0)
    is_correct: bool = False


class CsvImportSchema(BaseModel):
    content: str
    note_type: str = Field(min_length=1, max_length=40)
    deck_id: UUID
    field_columns: list[int | None]
    delimiter: str | None = Field(default=None, min_length=1, max_length=1)
    has_header: bool | None = None
    guid_column: int | None = Field(default=None, ge=0)
    tags_column: int | None = Field(default=None, ge=0)
    priority_column: int | None = Field(default=None, ge=0)
    retention_column: int | None = Field(default=None, ge=0)
    option_columns: list[CsvOptionColumnSchema] = Field(default_factory=list)
    existing_notes: ExistingNotes = "update"
    match_scope: MatchScope = "notetype"
    tag_all: list[str] = Field(default_factory=list)
    tag_updated: list[str] = Field(default_factory=list)
    default_priority: int = Field(default=3, ge=1, le=5)
    default_retention: float | None = Field(default=None, ge=0.80, le=0.97)


class NotesJsonImportSchema(BaseModel):
    content: str
    note_type: str = Field(min_length=1, max_length=40)
    deck_id: UUID
    existing_notes: ExistingNotes = "update"
    match_scope: MatchScope = "notetype"
    tag_all: list[str] = Field(default_factory=list)
    tag_updated: list[str] = Field(default_factory=list)
    default_priority: int = Field(default=3, ge=1, le=5)
    default_retention: float | None = Field(default=None, ge=0.80, le=0.97)


class LibraryJsonImportSchema(BaseModel):
    content: str
    mode: Literal["auto", "restore", "merge"] = "auto"
    existing_notes: ExistingNotes = "update"
    match_scope: MatchScope = "notetype"
    tag_all: list[str] = Field(default_factory=list)
    tag_updated: list[str] = Field(default_factory=list)


class FszcNoteTypeOut(BaseModel):
    key: str
    name: str
    is_builtin: bool
    fields: list[str]
    matches_hint: bool = False


class FszcRecordIssueOut(BaseModel):
    code: str
    message: str
    record: int


class FszcRecordSampleOut(BaseModel):
    record: int
    filename: str
    fields: dict[str, str]
    tags: list[str] = Field(default_factory=list)
    guid: str | None = None
    source_id: str | None = None


class FszcInspectOut(BaseModel):
    format: Literal["fszc"] = "fszc"
    format_version: int
    note_type_hint: str
    record_count: int
    media_count: int
    media_bytes: int
    container_size: int
    field_names: list[str]
    note_types: list[FszcNoteTypeOut] = Field(default_factory=list)
    samples: list[FszcRecordSampleOut] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    errors: list[FszcRecordIssueOut] = Field(default_factory=list)


class FszcImportOptionsSchema(BaseModel):
    note_type: str = Field(min_length=1, max_length=40)
    deck_id: UUID
    existing_notes: ExistingNotes = "update"
    match_scope: MatchScope = "notetype"
    tag_all: list[str] = Field(default_factory=list)
    tag_updated: list[str] = Field(default_factory=list)
    default_priority: int = Field(default=3, ge=1, le=5)
    default_retention: float | None = Field(default=None, ge=0.80, le=0.97)


class ImportIssueOut(BaseModel):
    code: str
    message: str
    row: int | None = None
    column: int | None = None
    field: str | None = None


class ImportReportOut(BaseModel):
    format: Literal["csv", "notes-json", "library-json", "fszc"]
    mode: str | None = None
    added: int = 0
    updated: int = 0
    unchanged: int = 0
    ignored: int = 0
    skipped: int = 0
    total_rows: int = 0
    counts: dict[str, int] = Field(default_factory=dict)
    errors: list[ImportIssueOut] = Field(default_factory=list)
    errors_total: int = 0
    errors_truncated: bool = False
    warnings: list[ImportIssueOut] = Field(default_factory=list)
