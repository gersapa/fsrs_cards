"""Recycle-bin domain errors; mapped to the API envelope in shared.errors."""

from __future__ import annotations


class RecycleBinError(Exception):
    """Base class for content recycle-bin failures."""


class RecycleBinConflict(RecycleBinError):
    """A purge could not complete atomically; the transaction was rolled back."""

    def __init__(self, message: str = "The Recycle Bin action could not be completed.") -> None:
        super().__init__(message)
