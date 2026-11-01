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
