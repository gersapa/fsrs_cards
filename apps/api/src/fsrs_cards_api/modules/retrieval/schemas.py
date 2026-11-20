"""Pydantic schemas for the retrieval API."""

from __future__ import annotations

from uuid import UUID

from pydantic import BaseModel, Field, field_validator

MAX_SUGGEST_DRAFT_CHARS = 8_000
MAX_SUGGEST_FIELDS = 100
# The API ceiling stays permissive for the Browser; callers such as the assistant
# tool keep their own smaller bound.
RETRIEVAL_MAX_LIMIT = 100


class RetrievalHitOut(BaseModel):
    note_id: UUID
    deck_id: UUID
    note_type: str
    fields: dict[str, str]
    tags: list[str]
    score: float


class RetrievalSearchSchema(BaseModel):
    query: str | None = Field(default=None, max_length=1_000)
    note_id: UUID | None = None
    filter: str = Field(default="", max_length=1_000)
    limit: int = Field(default=10, ge=1, le=RETRIEVAL_MAX_LIMIT)
    min_score: float | None = Field(default=None, ge=-1.0, le=1.0)


class RetrievalSearchOut(BaseModel):
    items: list[RetrievalHitOut]
    matched: int
    indexed: int
    total: int
    coverage: float


class RetrievalSuggestSchema(BaseModel):
    note_type: str = Field(min_length=1, max_length=40)
    fields: dict[str, str] = Field(default_factory=dict)
    limit: int = Field(
        default=RETRIEVAL_MAX_LIMIT, ge=1, le=RETRIEVAL_MAX_LIMIT
    )

    @field_validator("fields")
    @classmethod
    def _bounded_fields(cls, value: dict[str, str]) -> dict[str, str]:
        if len(value) > MAX_SUGGEST_FIELDS:
            raise ValueError(f"at most {MAX_SUGGEST_FIELDS} fields")
        total = sum(len(name) + len(text) for name, text in value.items())
        if total > MAX_SUGGEST_DRAFT_CHARS:
            raise ValueError(
                f"draft text must be at most {MAX_SUGGEST_DRAFT_CHARS} characters"
            )
        return value


class RetrievalSuggestedTagOut(BaseModel):
    name: str
    score: float
    support: int


class RetrievalSuggestedDeckOut(BaseModel):
    deck_id: UUID
    score: float
    support: int


class RetrievalSuggestOut(BaseModel):
    tags: list[RetrievalSuggestedTagOut]
    decks: list[RetrievalSuggestedDeckOut]
    indexed: int
    total: int
    coverage: float


class RetrievalStatusOut(BaseModel):
    available: bool
    model_id: str | None
    dimension: int | None
    indexed: int
    total: int
    stale: int
    coverage: float


MAX_INDEX_NOTES = 200


class RetrievalIndexSchema(BaseModel):
    limit: int = Field(default=100, ge=1, le=200)


class RetrievalIndexOut(BaseModel):
    processed: int
    indexed: int
    total: int
    remaining: int
    model_id: str


class RetrievalIndexNotesSchema(BaseModel):
    note_ids: list[UUID] = Field(min_length=1, max_length=MAX_INDEX_NOTES)


class RetrievalIndexNotesOut(BaseModel):
    processed: int
    skipped: int
    model_id: str
