"""Retrieval domain errors."""

from __future__ import annotations


class RetrievalError(Exception):
    """Base class for retrieval failures."""


class RetrievalUnavailable(RetrievalError):
    """No local embedding model is installed or enabled."""


class RetrievalBusy(RetrievalError):
    """Another indexing request for this user is already running."""
