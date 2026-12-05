"""Import/export request and response schemas (import side)."""

from __future__ import annotations

from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

from fsrs_cards_api.modules.content.schemas import (
    ImportanceTier,
    RsdScopeSchema,
)

ExistingNotes = Literal["update", "ignore", "preserve", "duplicate"]
MatchScope = Literal["notetype", "notetype_and_deck"]
Delimiter = Literal["\t", "|"]


class SplitSetPartOut(BaseModel):
    name: str
    size: int
    sha256: str
    notes: int = 0
    cards: int = 0
    media_count: int = 0
    media_bytes: int = 0


class SplitSetOut(BaseModel):
    set_id: str
    archive_name: str
    part: int
    part_count: int
    parts: list[SplitSetPartOut] = Field(default_factory=list)


class SetBeginOut(BaseModel):
    set_id: str
    format: Literal["fszc", "fszd"]
    part_count: int
    parts: list[SplitSetPartOut] = Field(default_factory=list)


class SetStagedOut(BaseModel):
    set_id: str
    staged: list[str] = Field(default_factory=list)
    missing: list[str] = Field(default_factory=list)
    complete: bool = False
CsvExportFormat = Literal["qa", "simple"]


class CollectionScope(BaseModel):
    kind: Literal["collection"]


class DeckScope(BaseModel):
    kind: Literal["deck"]
    deck_id: UUID
    include_subdecks: bool = False


class SearchScope(BaseModel):
    kind: Literal["search"]
    query: str = ""
    # Derived RSD scope beside the query; never part of the search grammar.
    rsd: RsdScopeSchema | None = None


class NotesScope(BaseModel):
    kind: Literal["notes"]
    note_guids: list[str] = Field(default_factory=list)
    note_ids: list[UUID] = Field(default_factory=list)


ExportScopeType = CollectionScope | DeckScope | SearchScope | NotesScope
CsvExportScopeType = (
    CollectionScope | DeckScope | NotesScope | SearchScope
)
DeckExportScopeType = DeckScope | NotesScope | SearchScope
ExportScope = Annotated[ExportScopeType, Field(discriminator="kind")]
CsvExportScope = Annotated[CsvExportScopeType, Field(discriminator="kind")]
DeckExportScope = Annotated[DeckExportScopeType, Field(discriminator="kind")]


class ExportJsonRequest(BaseModel):
    scope: ExportScope


class ExportCsvRequest(BaseModel):
    scope: CsvExportScope
    note_type: str | None = Field(default=None, max_length=40)
    delimiter: Delimiter = "\t"
    format: CsvExportFormat = "qa"
    include_guid: bool = True


class NotesTableRequest(BaseModel):
    scope: CsvExportScope
    note_type: str | None = Field(default=None, max_length=40)
    delimiter: Delimiter = "\t"
    html: bool = True
    include_note_type: bool = False
    include_deck: bool = False
    include_tags: bool = True
    include_guid: bool = True
    include_importance: bool = True
    include_retention: bool = True


class CardsTableRequest(BaseModel):
    scope: CsvExportScope
    delimiter: Delimiter = "\t"
    html: bool = True


class TableSummaryOut(BaseModel):
    rows: int
    columns: int


class ImportInspectSchema(BaseModel):
    content: str
    note_type: str | None = Field(default=None, max_length=40)
    delimiter: Delimiter | None = None
    has_header: bool | None = None


class InspectColumnOut(BaseModel):
    index: int
    label: str
    non_empty: int
    samples: list[str]


class CsvHeaderOut(BaseModel):
    """Hints from the optional ``#key:value`` lines above the table."""

    separator: str | None = None
    separator_label: str | None = None
    note_type: str | None = None
    deck: str | None = None
    tags: list[str] = Field(default_factory=list)
    columns: list[str] | None = None
    guid_column: int | None = None
    tags_column: int | None = None
    importance_column: int | None = None
    retention_column: int | None = None
    notetype_column: int | None = None
    deck_column: int | None = None
    warnings: list[str] = Field(default_factory=list)


class CsvColumnProfileValueOut(BaseModel):
    value: str
    count: int
    samples: list[list[str]]


class CsvColumnProfileOut(BaseModel):
    """A low-cardinality column, so the panel can preview one row per value.

    ``total`` counts every distinct non-empty value; ``truncated`` means more
    values exist than ``values`` carries. ``blank_count`` counts empty cells,
    which the importer resolves with the selected note type.
    """

    column: int
    values: list[CsvColumnProfileValueOut]
    total: int
    truncated: bool
    blank_count: int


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
    header: CsvHeaderOut | None = None
    profiles: list[CsvColumnProfileOut] = Field(default_factory=list)


class InspectNotePreviewOut(BaseModel):
    note_type: str | None = None
    deck: str | None = None
    first_field: str
    tags: list[str] = Field(default_factory=list)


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
    CsvInspectOut | LibraryJsonInspectOut,
    Field(discriminator="format"),
]


class CsvOptionColumnSchema(BaseModel):
    column: int = Field(ge=0)
    is_correct: bool = False


class CsvImportSchema(BaseModel):
    content: str
    note_type: str = Field(min_length=1, max_length=40)
    deck_id: UUID
    deck_path: str | None = Field(default=None, max_length=1000)
    create_missing_decks: bool = True
    field_columns: list[int | None]
    delimiter: Delimiter | None = None
    has_header: bool | None = None
    first_row_header: bool | None = None
    guid_column: int | None = Field(default=None, ge=0)
    tags_column: int | None = Field(default=None, ge=0)
    importance_column: int | None = Field(default=None, ge=0)
    retention_column: int | None = Field(default=None, ge=0)
    notetype_column: int | None = Field(default=None, ge=0)
    deck_column: int | None = Field(default=None, ge=0)
    html: bool | None = None
    option_columns: list[CsvOptionColumnSchema] = Field(default_factory=list)
    existing_notes: ExistingNotes = "update"
    match_scope: MatchScope = "notetype"
    tag_all: list[str] = Field(default_factory=list)
    tag_updated: list[str] = Field(default_factory=list)
    default_importance: ImportanceTier = "c"
    default_retention: float | None = Field(default=None, ge=0.80, le=0.97)
    single_transaction: bool = True
    progress_id: str | None = Field(default=None, max_length=64)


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
    note_type_name: str = ""
    note_type_fields: list[str] = Field(default_factory=list)
    matched_note_type_key: str | None = None
    qbank_id: str = ""
    year: str = ""
    deck_path: str | None = None
    record_count: int
    media_count: int
    media_bytes: int
    container_size: int
    source: str | None = None
    records_without_source: int = 0
    field_names: list[str]
    note_types: list[FszcNoteTypeOut] = Field(default_factory=list)
    samples: list[FszcRecordSampleOut] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    errors: list[FszcRecordIssueOut] = Field(default_factory=list)
    set: SplitSetOut | None = None


class FszcImportOptionsSchema(BaseModel):
    note_type: str | None = Field(default=None, max_length=40)
    deck_id: UUID
    deck_path: str | None = Field(default=None, max_length=1000)
    existing_notes: ExistingNotes = "update"
    match_scope: MatchScope = "notetype"
    tag_all: list[str] = Field(default_factory=list)
    tag_updated: list[str] = Field(default_factory=list)
    default_importance: ImportanceTier = "c"
    default_retention: float | None = Field(default=None, ge=0.80, le=0.97)
    source: str | None = Field(default=None, max_length=200)
    replace_existing_source: bool = False


class FszcProgressOut(BaseModel):
    phase: Literal[
        "reading", "media", "notes", "writing", "done", "cancelled", "failed"
    ]
    processed: int = 0
    total: int = 0
    current: str | None = None
    done: bool = False
    cancelled: bool = False
    message: str | None = None
    stage: str | None = None
    stage_index: int = 0
    stage_count: int = 0
    unit: str | None = None
    overall_processed: int = 0
    overall_unit: Literal["records"] = "records"


class ImportIssueOut(BaseModel):
    code: str
    message: str
    row: int | None = None
    column: int | None = None
    field: str | None = None


class ImportDetailOut(BaseModel):
    row: int | None = None
    action: Literal["new", "updated", "skipped", "failed"]
    note_id: UUID | None = None
    guid: str | None = None
    note_type: str | None = None
    deck: str | None = None
    code: str | None = None
    message: str | None = None


class ImportGroupOut(BaseModel):
    count: int = 0
    note_ids: list[UUID] = Field(default_factory=list)
    note_ids_total: int = 0
    details: list[ImportDetailOut] = Field(default_factory=list)


class ImportGroupsOut(BaseModel):
    new: ImportGroupOut = Field(default_factory=ImportGroupOut)
    updated: ImportGroupOut = Field(default_factory=ImportGroupOut)
    skipped: ImportGroupOut = Field(default_factory=ImportGroupOut)
    failed: ImportGroupOut = Field(default_factory=ImportGroupOut)


class ImportReportOut(BaseModel):
    format: Literal["csv", "library-json", "fszc", "fsz", "fszd"]
    mode: str | None = None
    report_id: str | None = None
    added: int = 0
    updated: int = 0
    unchanged: int = 0
    ignored: int = 0
    skipped: int = 0
    total_rows: int = 0
    cancelled: bool = False
    rolled_back: bool = False
    counts: dict[str, int] = Field(default_factory=dict)
    errors: list[ImportIssueOut] = Field(default_factory=list)
    errors_total: int = 0
    errors_truncated: bool = False
    warnings: list[ImportIssueOut] = Field(default_factory=list)
    details: list[ImportDetailOut] = Field(default_factory=list)
    groups: ImportGroupsOut | None = None


# -- full collection archive (.fsz) ------------------------------------------


class FszExportRequest(BaseModel):
    mode: Literal["full", "fresh"] = "full"
    include_media: bool = True
    include_presets: bool = True
    progress_id: str | None = Field(default=None, max_length=64)


class FszdExportRequest(BaseModel):
    scope: DeckExportScope
    mode: Literal["full", "fresh"] = "full"
    include_media: bool = True
    include_presets: bool = True
    progress_id: str | None = Field(default=None, max_length=64)


class FszcExportRequest(BaseModel):
    scope: CsvExportScope
    qbank_id: str = Field(min_length=1, max_length=64)
    year: str = Field(pattern=r"^\d{4}$")
    deck_path: str | None = Field(default=None, max_length=1000)
    include_media: bool = True
    progress_id: str | None = Field(default=None, max_length=64)


class FszcExportSummaryOut(BaseModel):
    records: int
    note_type: str | None = None
    media_count: int = 0


class FszcExportSummaryRequest(BaseModel):
    scope: CsvExportScope


class FszSummaryOut(BaseModel):
    notes: int
    cards: int
    review_logs: int
    media: int
    media_bytes: int


class FszSectionOut(BaseModel):
    name: str
    part: int
    parts: int
    records: int
    bytes: int


class FszInspectOut(BaseModel):
    format: Literal["fsz", "fszd"] = "fsz"
    format_version: int
    schema_version: int
    exported_at: str
    mode: Literal["full", "fresh"]
    kind: Literal["collection", "deck", "notes"] = "collection"
    scope: dict[str, Any] | None = None
    counts: dict[str, int] = Field(default_factory=dict)
    media_included: bool
    media_count: int
    media_bytes: int
    container_size: int
    can_restore: bool
    sections: list[FszSectionOut] = Field(default_factory=list)
    notes_preview: list[InspectNotePreviewOut] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    set: SplitSetOut | None = None


class FszImportOptionsSchema(BaseModel):
    mode: Literal["auto", "restore", "merge"] = "auto"
    existing_notes: ExistingNotes = "update"
    match_scope: MatchScope = "notetype"
    tag_all: list[str] = Field(default_factory=list)
    tag_updated: list[str] = Field(default_factory=list)
    include_learning_progress: bool = True
    notes_update: Literal["newer", "always", "never"] | None = None
    note_types_update: Literal["newer", "always", "never"] = "newer"


FileInspectOut = Annotated[
    CsvInspectOut | LibraryJsonInspectOut | FszInspectOut | FszcInspectOut,
    Field(discriminator="format"),
]


# -- portable note type files ------------------------------------------------


class NoteTypeSourceOut(BaseModel):
    app: str = "fsrs-cards"
    library_schema_version: int
    kind: Literal["builtin", "custom"]
    key: str


class NoteTypeDefinitionFieldOut(BaseModel):
    name: str
    field_type: str
    required: bool
    ordinal: int
    description: str | None = None
    font_name: str | None = None
    font_size: int | None = None
    html_editor: bool = False
    rtl: bool = False
    collapsed: bool = False
    exclude_from_search: bool = False


class NoteTypeDefinitionTemplateOut(BaseModel):
    key: str
    name: str
    ordinal: int
    render: dict[str, Any]


class NoteTypeDefinitionOut(BaseModel):
    name: str
    schema_version: int
    latex_header: str | None = None
    latex_footer: str | None = None
    latex_svg: bool = False
    sort_field_ordinal: int = 0
    allows_multiple_correct: bool = False
    quick_add: bool = False
    fields: list[NoteTypeDefinitionFieldOut]
    templates: list[NoteTypeDefinitionTemplateOut]


class NoteTypeDocumentOut(BaseModel):
    format: Literal["fsrs-cards-note-type"] = "fsrs-cards-note-type"
    format_version: Literal[1] = 1
    exported_at: str
    source: NoteTypeSourceOut
    note_type: NoteTypeDefinitionOut


class NoteTypeImportInspectSchema(BaseModel):
    content: str


class NoteTypeImportSchema(BaseModel):
    content: str
    name: str | None = Field(default=None, min_length=1, max_length=100)


class NoteTypeImportIssueOut(BaseModel):
    code: str
    message: str


class NoteTypeFieldPreviewOut(BaseModel):
    name: str
    field_type: str
    required: bool
    ordinal: int
    sort_field: bool
    html_editor: bool = False
    rtl: bool = False
    collapsed: bool = False
    exclude_from_search: bool = False


class NoteTypeTemplatePreviewOut(BaseModel):
    key: str
    name: str
    ordinal: int
    kind: str
    answer_mode: str | None = None
    requires_field: str | None = None
    has_css: bool = False
    choice_count: int = 0
    correct_field: str | None = None


class NoteTypeOptionsPreviewOut(BaseModel):
    latex_svg: bool
    allows_multiple_correct: bool
    quick_add: bool
    has_latex_header: bool
    has_latex_footer: bool
    sort_field_name: str | None


class NoteTypeImportInspectOut(BaseModel):
    format: Literal["note-type"] = "note-type"
    format_version: int
    exported_at: str | None = None
    source_kind: Literal["builtin", "custom"] | None = None
    source_key: str | None = None
    name: str
    proposed_name: str
    kind: str
    field_count: int
    template_count: int
    fields: list[NoteTypeFieldPreviewOut] = Field(default_factory=list)
    templates: list[NoteTypeTemplatePreviewOut] = Field(default_factory=list)
    options: NoteTypeOptionsPreviewOut
    can_import: bool
    warnings: list[NoteTypeImportIssueOut] = Field(default_factory=list)
    errors: list[NoteTypeImportIssueOut] = Field(default_factory=list)
