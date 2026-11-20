"""Transfer-module errors."""

from __future__ import annotations


class TransferError(Exception):
    """Base class for import/export failures."""


class ImportValidationError(TransferError, ValueError):
    """The payload is invalid or violates storage/domain constraints."""


class UnsupportedFormatVersion(TransferError, ValueError):
    def __init__(self, version: str | None) -> None:
        super().__init__(f"Unsupported import format version: {version}")
        self.version = version


class UnsupportedLibrarySchema(TransferError, ValueError):
    def __init__(self, version: str | None) -> None:
        super().__init__(
            f"Library schema version {version} is newer than this application supports"
        )
        self.version = version


class LibraryNotEmpty(TransferError):
    def __init__(self) -> None:
        super().__init__(
            "JSON import requires an empty library; use CSV to add content to a "
            "non-empty library"
        )


class InvalidCsvRequest(TransferError, ValueError):
    """The CSV import request is structurally invalid."""


class InvalidImportRequest(TransferError, ValueError):
    """An import request (CSV or Library JSON) is malformed."""


class RetiredNotesJsonFormat(ImportValidationError):
    """A Notes JSON payload was supplied after the format was removed."""

    def __init__(self) -> None:
        super().__init__(
            "Notes JSON (format 'fsrs-cards-notes') is no longer supported; "
            "import CSV/TSV for Q&A text, or Library JSON for a full document."
        )


class ContainerFormatError(TransferError, ValueError):
    """The .fszc ZIP container is malformed or violates the format rules."""


class UnsupportedContainerVersion(TransferError, ValueError):
    def __init__(self, version: str | None) -> None:
        super().__init__(f"Unsupported container format version: {version}")
        self.version = version


class ContainerTooLarge(TransferError):
    def __init__(self, limit: int) -> None:
        gigabytes = limit / 1_000_000_000
        super().__init__(
            "The container or its contents exceed the limit of "
            f"{limit:,} bytes ({gigabytes:.1f} GB)."
        )
        self.limit = limit


class ExportScopeError(TransferError, ValueError):
    """The requested export scope is empty, unknown, or unsupported."""


class NoteTypeFileTooLarge(TransferError):
    """A portable note type file exceeds the accepted size."""

    def __init__(self, limit: int) -> None:
        megabytes = limit / (1024 * 1024)
        super().__init__(
            "The note type file exceeds the limit of "
            f"{limit:,} bytes ({megabytes:.0f} MiB)."
        )
        self.limit = limit


class LegacyJsonFormat(TransferError, ValueError):
    """A v1 native JSON payload was supplied after the format was replaced."""

    def __init__(self) -> None:
        super().__init__(
            "Native JSON format version 1 is no longer supported; re-export "
            "from this version."
        )


class ImportProgressNotFound(TransferError):
    """The import progress id is unknown or has expired."""


class ArchiveFormatError(TransferError, ValueError):
    """The .fsz archive is malformed or violates the format rules."""


class UnsupportedArchiveVersion(TransferError, ValueError):
    def __init__(self, version: str | None) -> None:
        super().__init__(f"Unsupported archive format version: {version}")
        self.version = version


class ArchiveValidationError(TransferError, ValueError):
    """The archive contents are inconsistent or fail validation."""


class ArchiveMediaError(TransferError, ValueError):
    """An archive media entry is missing, oversized, or does not match."""


class ArchiveTooLarge(TransferError):
    def __init__(self, limit: int) -> None:
        gigabytes = limit / 1_000_000_000
        super().__init__(
            "The archive or its contents exceed the limit of "
            f"{limit:,} bytes ({gigabytes:.1f} GB)."
        )
        self.limit = limit


class ArchiveCancelled(TransferError):
    """The export or import was cancelled by the user."""


class ArchiveProgressNotFound(TransferError):
    """The archive progress id is unknown or has expired."""
