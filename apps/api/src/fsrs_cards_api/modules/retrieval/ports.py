"""Ports for text embedding and vector storage."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Literal, Protocol
from uuid import UUID

from fsrs_core.kernel.ids import UserId

from .models import StoredVector

EmbeddingPurpose = Literal["query", "index"]


class TextEmbedder(Protocol):
    """A deterministic, local text embedder.

    Implementations must return L2-normalized vectors: retrieval ranks with a
    plain dot product and does not renormalize stored vectors.
    """

    model_id: str
    dimension: int

    def embed(
        self,
        texts: Sequence[str],
        *,
        purpose: EmbeddingPurpose = "query",
    ) -> list[list[float]]: ...


class RetrievalStore(Protocol):
    """Derived vector storage; never canonical note data."""

    def signatures(
        self,
        user_id: UserId,
        model_id: str,
        note_ids: Sequence[UUID] | None = None,
    ) -> Mapping[UUID, str]:
        """Stored content hashes without loading vector payloads.

        ``note_ids=None`` returns every row for the user/model; an explicitly
        empty sequence returns nothing.
        """
        ...

    def vectors(
        self,
        user_id: UserId,
        model_id: str,
    ) -> Mapping[UUID, StoredVector]: ...

    def upsert(
        self,
        user_id: UserId,
        vectors: Sequence[StoredVector],
    ) -> None: ...

    def clear(self, user_id: UserId) -> None: ...

    def delete_notes(self, user_id: UserId, note_ids: Sequence[UUID]) -> int:
        """Drop a permanently deleted note's derived vectors."""
        ...

    def count(self, user_id: UserId, model_id: str) -> int: ...

    def prune_other_models(
        self,
        user_id: UserId,
        keep_model_id: str,
    ) -> int: ...
