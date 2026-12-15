"""API error envelope and exception handlers."""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fsrs_core.kernel.errors import (
    CardNotFound,
    ConcurrencyConflict,
    DailyLimitExceeded,
    DuplicateReview,
    FsrsCoreError,
    InvalidReviewTime,
    PresetNotFound,
    SettingsNotFound,
    ValidationError,
)
from starlette.exceptions import HTTPException as StarletteHTTPException

from fsrs_cards_api.modules.assistant.errors import (
    AssistantError,
    AutomationTokenLimit,
    AutomationTokenNotFound,
    AutomationTokenScopeError,
    BridgeRateLimited,
    InsufficientScope,
    ProposalConflict,
    ProposalLimitExceeded,
    ProposalNotFound,
    ProposalRateLimited,
    SelectionEmpty,
    UnsupportedProposalKind,
)
from fsrs_cards_api.modules.content.errors import (
    CardDefinitionNotFound,
    CardSuspended,
    ContentEditConflict,
    ContentError,
    DeckHasChildren,
    DeckHasNotes,
    DeckNotFound,
    DuplicateName,
    DuplicateNoteType,
    GroupNotFound,
    InvalidDeck,
    InvalidGroup,
    InvalidNote,
    InvalidNoteType,
    InvalidPriority,
    InvalidPriorityLabels,
    InvalidWeightProfile,
    NoteNotFound,
    NoteTypeInUse,
    NoteTypeNotFound,
    PresetReferencedByDeck,
    ReservedNoteTypeName,
    TagChangeConflict,
    WeightProfileNotFound,
)
from fsrs_cards_api.modules.documents.errors import (
    DocumentFolderNotFound,
    DocumentNotFound,
    InvalidDocument,
    InvalidDocumentFolder,
)
from fsrs_cards_api.modules.import_export.errors import (
    ArchiveCancelled,
    ArchiveFormatError,
    ArchiveMediaError,
    ArchiveProgressNotFound,
    ArchiveTooLarge,
    ArchiveValidationError,
    ContainerFormatError,
    ContainerTooLarge,
    ExportScopeError,
    ImportProgressNotFound,
    ImportValidationError,
    InvalidCsvRequest,
    InvalidImportRequest,
    LegacyJsonFormat,
    LibraryNotEmpty,
    NoteTypeFileTooLarge,
    RetiredNotesJsonFormat,
    TransferError,
    UnsupportedArchiveVersion,
    UnsupportedContainerVersion,
    UnsupportedFormatVersion,
    UnsupportedLibrarySchema,
)
from fsrs_cards_api.modules.maintenance.errors import (
    BackupConflict,
    BackupError,
    InvalidBackupRequest,
)
from fsrs_cards_api.modules.media.errors import (
    InvalidMedia,
    InvalidMediaName,
    InvalidMediaTag,
    MediaBlobMissing,
    MediaError,
    MediaInUse,
    MediaNotFound,
    MediaTooLarge,
    UnsupportedMediaType,
)
from fsrs_cards_api.modules.pronunciation.errors import (
    PronunciationBusy,
    PronunciationCustomWordInvalid,
    PronunciationCustomWordsUnavailable,
    PronunciationError,
    PronunciationSynthesisError,
    PronunciationTextEmpty,
    PronunciationTextTooLong,
    PronunciationUnavailable,
    PronunciationUnknownVoice,
)
from fsrs_cards_api.modules.recycle_bin.errors import RecycleBinConflict
from fsrs_cards_api.modules.retrieval.errors import (
    RetrievalBusy,
    RetrievalError,
    RetrievalUnavailable,
)
from fsrs_cards_api.modules.reviews.errors import (
    InvalidPresentationOption,
    NotMultipleChoice,
    PresentationConflict,
    PresentationError,
    PresentationNotAnswered,
    PresentationNotFound,
    PresentationStale,
    PresetRescheduleBusy,
    PresetRescheduleConflict,
    PresetRescheduleDisabled,
    PresetRescheduleError,
    PresetRescheduleProgressNotFound,
    ReviewNotFound,
    ReviewNotLatest,
    ReviewUndoConflict,
    ReviewUndoError,
    ReviewUndoSessionClosed,
    ReviewUndoUnavailable,
)
from fsrs_cards_api.modules.revision_simulator.errors import (
    RevisionJobActive,
    RevisionJobNotFound,
    RevisionSimulationRequestInvalid,
    RevisionSimulatorError,
    RevisionSimulatorUnavailable,
)
from fsrs_cards_api.modules.sessions.errors import (
    EmptyAheadHorizon,
    EmptySessionScope,
    InvalidScope,
    InvalidSessionSettings,
    NoActiveSession,
    ScheduledAheadNotAllowed,
    SessionConflict,
    SessionError,
    SessionItemNotFound,
    SessionItemNotPlanned,
    SessionNotActive,
    SessionNotDeleted,
    SessionNotFound,
)
from fsrs_cards_api.modules.simulation.errors import SimulationRequestTooLarge

logger = logging.getLogger(__name__)


class ApiError(Exception):
    """An error that maps directly to the public error envelope."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: Any = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details
        self.headers = headers


def envelope(code: str, message: str, details: Any = None) -> dict[str, Any]:
    error: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        error["details"] = details
    return {"error": error}


def _domain_handler(status: int, code: str) -> Callable[[Request, Exception], Any]:
    async def handler(request: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(status_code=status, content=envelope(code, str(exc)))

    return handler


def _validation_details(errors: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep location and reason; never echo the submitted value."""
    details: list[dict[str, Any]] = []
    for error in errors:
        details.append(
            {
                "type": error.get("type"),
                "loc": error.get("loc"),
                "msg": error.get("msg"),
            }
        )
    return details


def install_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(
        ApiError,
        lambda request, exc: JSONResponse(
            status_code=exc.status_code,
            content=envelope(exc.code, exc.message, exc.details),
            headers=exc.headers,
        ),
    )

    @app.exception_handler(RequestValidationError)
    async def validation_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content=envelope(
                "validation_error",
                "Request validation failed.",
                _validation_details(jsonable_encoder(exc.errors())),
            ),
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=envelope("http_error", str(exc.detail)),
        )

    mappings: list[tuple[type[Exception], int, str]] = [
        (ValidationError, 422, "validation_error"),
        (InvalidReviewTime, 422, "invalid_review_time"),
        (PresetNotFound, 404, "not_found"),
        (SettingsNotFound, 404, "not_found"),
        (CardNotFound, 404, "not_found"),
        (NoteTypeNotFound, 404, "not_found"),
        (DeckNotFound, 404, "not_found"),
        (NoteNotFound, 404, "not_found"),
        (CardDefinitionNotFound, 404, "not_found"),
        (CardSuspended, 409, "card_suspended"),
        (GroupNotFound, 404, "not_found"),
        (WeightProfileNotFound, 404, "not_found"),
        (ConcurrencyConflict, 409, "conflict"),
        (DailyLimitExceeded, 409, "daily_limit_exceeded"),
        (DuplicateReview, 409, "duplicate_review"),
        (DeckHasChildren, 409, "conflict"),
        (DeckHasNotes, 409, "conflict"),
        (PresetReferencedByDeck, 409, "conflict"),
        (DuplicateName, 409, "conflict"),
        (DuplicateNoteType, 409, "conflict"),
        (ReservedNoteTypeName, 409, "note_type_name_reserved"),
        (NoteTypeInUse, 409, "conflict"),
        (ContentEditConflict, 409, "conflict"),
        (TagChangeConflict, 409, "conflict"),
        (InvalidNote, 422, "validation_error"),
        (InvalidNoteType, 422, "validation_error"),
        (InvalidDeck, 422, "validation_error"),
        (InvalidGroup, 422, "validation_error"),
        (InvalidPriority, 422, "validation_error"),
        (InvalidPriorityLabels, 422, "validation_error"),
        (InvalidWeightProfile, 422, "validation_error"),
        (ContentError, 422, "content_error"),
        (SessionNotFound, 404, "not_found"),
        (SessionItemNotFound, 404, "not_found"),
        (NoActiveSession, 409, "no_active_session"),
        (SessionNotActive, 409, "conflict"),
        (SessionNotDeleted, 409, "conflict"),
        (SessionItemNotPlanned, 409, "conflict"),
        (SessionConflict, 409, "conflict"),
        (EmptySessionScope, 422, "empty_session"),
        (EmptyAheadHorizon, 422, "empty_ahead_horizon"),
        (ScheduledAheadNotAllowed, 409, "ahead_not_allowed"),
        (InvalidScope, 422, "validation_error"),
        (InvalidSessionSettings, 422, "validation_error"),
        (SessionError, 422, "session_error"),
        (RecycleBinConflict, 409, "recycle_bin_conflict"),
        (DocumentNotFound, 404, "document_not_found"),
        (InvalidDocument, 422, "validation_error"),
        (DocumentFolderNotFound, 404, "document_folder_not_found"),
        (InvalidDocumentFolder, 422, "validation_error"),
        (PresentationNotFound, 404, "not_found"),
        (PresentationStale, 409, "presentation_stale"),
        (PresentationNotAnswered, 409, "presentation_not_answered"),
        (PresentationConflict, 409, "conflict"),
        (NotMultipleChoice, 422, "validation_error"),
        (InvalidPresentationOption, 422, "validation_error"),
        (PresentationError, 422, "presentation_error"),
        (ReviewNotFound, 404, "not_found"),
        (ReviewNotLatest, 409, "review_not_latest"),
        (ReviewUndoUnavailable, 409, "review_undo_unavailable"),
        (ReviewUndoConflict, 409, "review_undo_conflict"),
        (ReviewUndoSessionClosed, 409, "review_undo_session_closed"),
        (ReviewUndoError, 409, "review_undo_error"),
        (PresetRescheduleDisabled, 409, "reschedule_disabled"),
        (PresetRescheduleConflict, 409, "reschedule_conflict"),
        (PresetRescheduleBusy, 409, "reschedule_in_progress"),
        (PresetRescheduleProgressNotFound, 404, "not_found"),
        (PresetRescheduleError, 422, "reschedule_error"),
        (LibraryNotEmpty, 409, "library_not_empty"),
        (UnsupportedFormatVersion, 422, "unsupported_format_version"),
        (UnsupportedContainerVersion, 422, "unsupported_container_version"),
        (ContainerFormatError, 422, "container_format_error"),
        (ImportProgressNotFound, 404, "not_found"),
        (ContainerTooLarge, 413, "container_too_large"),
        (NoteTypeFileTooLarge, 413, "note_type_file_too_large"),
        (UnsupportedLibrarySchema, 422, "unsupported_library_schema_version"),
        (LegacyJsonFormat, 422, "legacy_json_format"),
        (RetiredNotesJsonFormat, 422, "notes_json_retired"),
        (ImportValidationError, 422, "import_validation_error"),
        (InvalidCsvRequest, 422, "validation_error"),
        (InvalidImportRequest, 422, "validation_error"),
        (ExportScopeError, 422, "invalid_export_scope"),
        (ArchiveFormatError, 422, "archive_format_error"),
        (UnsupportedArchiveVersion, 422, "unsupported_archive_version"),
        (ArchiveValidationError, 422, "archive_validation_error"),
        (ArchiveMediaError, 422, "archive_media_error"),
        (ArchiveTooLarge, 413, "archive_too_large"),
        (ArchiveCancelled, 409, "transfer_cancelled"),
        (ArchiveProgressNotFound, 404, "not_found"),
        (TransferError, 422, "transfer_error"),
        (InvalidBackupRequest, 422, "invalid_backup_request"),
        (BackupConflict, 409, "backup_conflict"),
        (BackupError, 500, "backup_failed"),
        (MediaNotFound, 404, "not_found"),
        (MediaBlobMissing, 500, "media_blob_missing"),
        (MediaInUse, 409, "media_in_use"),
        (UnsupportedMediaType, 415, "unsupported_media_type"),
        (MediaTooLarge, 413, "media_too_large"),
        (InvalidMediaName, 422, "invalid_media_name"),
        (InvalidMediaTag, 422, "invalid_media_tag"),
        (InvalidMedia, 422, "invalid_media"),
        (MediaError, 422, "media_error"),
        (ProposalNotFound, 404, "not_found"),
        (ProposalConflict, 409, "proposal_conflict"),
        (UnsupportedProposalKind, 422, "unsupported_proposal_kind"),
        (ProposalLimitExceeded, 422, "proposal_limit"),
        (ProposalRateLimited, 429, "rate_limited"),
        (SelectionEmpty, 422, "empty_selection"),
        (AutomationTokenNotFound, 404, "not_found"),
        (AutomationTokenLimit, 422, "automation_token_limit"),
        (AutomationTokenScopeError, 422, "automation_token_scope"),
        (InsufficientScope, 403, "insufficient_scope"),
        (BridgeRateLimited, 429, "rate_limited"),
        (AssistantError, 422, "assistant_error"),
        (RetrievalUnavailable, 503, "retrieval_unavailable"),
        (RetrievalBusy, 409, "retrieval_busy"),
        (RetrievalError, 422, "retrieval_error"),
        (PronunciationUnavailable, 503, "pronunciation_unavailable"),
        (PronunciationBusy, 409, "pronunciation_busy"),
        (PronunciationTextEmpty, 422, "pronunciation_empty_text"),
        (PronunciationTextTooLong, 422, "pronunciation_text_too_long"),
        (PronunciationUnknownVoice, 422, "pronunciation_unknown_voice"),
        (PronunciationCustomWordInvalid, 422, "pronunciation_custom_word_invalid"),
        (
            PronunciationCustomWordsUnavailable,
            500,
            "pronunciation_custom_words_unavailable",
        ),
        (PronunciationSynthesisError, 500, "pronunciation_failed"),
        (PronunciationError, 422, "pronunciation_error"),
        (SimulationRequestTooLarge, 422, "simulation_too_large"),
        (RevisionJobNotFound, 404, "revision_job_not_found"),
        (RevisionJobActive, 409, "revision_job_active"),
        (RevisionSimulationRequestInvalid, 422, "revision_request_invalid"),
        (RevisionSimulatorUnavailable, 503, "revision_simulator_unavailable"),
        (RevisionSimulatorError, 422, "revision_simulator_error"),
    ]
    for error_type, status, code in mappings:
        app.add_exception_handler(error_type, _domain_handler(status, code))

    @app.exception_handler(FsrsCoreError)
    async def fsrs_handler(request: Request, exc: FsrsCoreError) -> JSONResponse:
        logger.exception("Unmapped fsrs_core error")
        return JSONResponse(status_code=500, content=envelope("scheduling_error", str(exc)))

    @app.exception_handler(Exception)
    async def unhandled_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled API error")
        return JSONResponse(status_code=500, content=envelope("internal_error", "Internal server error."))
