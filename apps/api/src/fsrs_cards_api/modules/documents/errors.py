"""Document domain errors; mapped to the API envelope in shared.errors."""

from __future__ import annotations


class DocumentError(Exception):
    """Base class for document failures."""


class InvalidDocument(DocumentError):
    """A document field failed validation."""


class DocumentNotFound(DocumentError):
    """The document does not exist for this user or is in the recycle bin."""

    def __init__(self, message: str = "The document was not found.") -> None:
        super().__init__(message)
