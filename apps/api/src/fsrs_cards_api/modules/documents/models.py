"""Frozen document domain models.

A document is standalone library content: not a note, not a card, and with no
scheduling state.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.shared.tags import canonical_tag

from .errors import InvalidDocument, InvalidDocumentFolder

TITLE_MAX_LENGTH = 200
FOLDER_NAME_MAX_LENGTH = 200
BODY_MAX_LENGTH = 200_000
CONTEXT_MAX_LENGTH = 2_000
SUMMARY_MAX_LENGTH = 20_000
COMMENTS_MAX_LENGTH = 50_000
SOURCE_MAX_LENGTH = 2_000
TAG_MAX_LENGTH = 512
MAX_TAGS = 100
TAGS_MAX_BYTES = 65_536


def validate_title(value: str) -> str:
    if len(value) > TITLE_MAX_LENGTH:
        raise InvalidDocument(
            f"document title must be at most {TITLE_MAX_LENGTH} characters"
        )
    return value


def validate_body(value: str) -> str:
    if len(value) > BODY_MAX_LENGTH:
        raise InvalidDocument(
            f"document body must be at most {BODY_MAX_LENGTH} characters"
        )
    return value


def validate_context(value: str) -> str:
    if len(value) > CONTEXT_MAX_LENGTH:
        raise InvalidDocument(
            f"document context must be at most {CONTEXT_MAX_LENGTH} characters"
        )
    return value


def validate_summary(value: str) -> str:
    if len(value) > SUMMARY_MAX_LENGTH:
        raise InvalidDocument(
            f"document summary must be at most {SUMMARY_MAX_LENGTH} characters"
        )
    return value


def validate_comments(value: str) -> str:
    if len(value) > COMMENTS_MAX_LENGTH:
        raise InvalidDocument(
            f"document comments must be at most {COMMENTS_MAX_LENGTH} characters"
        )
    return value


def validate_source(value: str) -> str:
    if len(value) > SOURCE_MAX_LENGTH:
        raise InvalidDocument(
            f"document source must be at most {SOURCE_MAX_LENGTH} characters"
        )
    return value


def validate_folder_name(value: str) -> str:
    name = value.strip()
    if name == "":
        raise InvalidDocumentFolder("a folder name cannot be empty")
    if len(name) > FOLDER_NAME_MAX_LENGTH:
        raise InvalidDocumentFolder(
            f"a folder name must be at most {FOLDER_NAME_MAX_LENGTH} characters"
        )
    return name


def normalize_tags(tags: Iterable[str]) -> tuple[str, ...]:
    """Return sorted canonical tags after enforcing document tag limits."""
    canonical = sorted({canonical_tag(tag) for tag in tags if tag.strip()})
    for tag in canonical:
        if len(tag) > TAG_MAX_LENGTH:
            raise InvalidDocument(
                f"tags must be at most {TAG_MAX_LENGTH} characters"
            )
    if len(canonical) > MAX_TAGS:
        raise InvalidDocument(
            f"a document may carry at most {MAX_TAGS} tags"
        )
    total = sum(len(tag.encode("utf-8")) for tag in canonical)
    if total > TAGS_MAX_BYTES:
        raise InvalidDocument("a document's tags must total at most 64 KiB")
    return tuple(canonical)


@dataclass(frozen=True, slots=True)
class Document:
    document_id: UUID
    user_id: UserId
    title: str
    body: str
    context: str
    summary: str
    comments: str
    source: str
    folder_id: UUID | None
    tags: tuple[str, ...]
    deleted_at: datetime | None
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class DocumentSummary:
    document_id: UUID
    title: str
    context: str
    folder_id: UUID | None
    tags: tuple[str, ...]
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class DocumentFolder:
    folder_id: UUID
    user_id: UserId
    parent_id: UUID | None
    name: str
    position: int
    created_at: datetime
    updated_at: datetime
