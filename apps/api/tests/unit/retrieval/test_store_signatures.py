"""Hash-only reads on both retrieval store adapters."""

from __future__ import annotations

from pathlib import Path
from uuid import UUID, uuid4

import numpy as np
from fsrs_core.kernel.ids import UserId
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from fsrs_cards_api.infrastructure.database import models as _database_models  # noqa: F401
from fsrs_cards_api.infrastructure.database.base import metadata
from fsrs_cards_api.infrastructure.retrieval import (
    models as _retrieval_models,  # noqa: F401
)
from fsrs_cards_api.infrastructure.retrieval.repositories import SqlRetrievalStore
from fsrs_cards_api.infrastructure.retrieval.sidecar import SqliteSidecarStore
from fsrs_cards_api.modules.retrieval.models import StoredVector

USER = UserId(UUID("00000000-0000-0000-0000-000000000001"))
MODEL = "test-model"


def _vector(note_id: UUID, content_hash: str, model_id: str = MODEL) -> StoredVector:
    return StoredVector(
        note_id=note_id,
        content_hash=content_hash,
        vector=np.asarray([0.1, 0.2, 0.3], dtype=np.float32),
        model_id=model_id,
    )


def _assert_signatures(store) -> None:
    first, second, third = uuid4(), uuid4(), uuid4()
    store.upsert(
        USER,
        [
            _vector(first, "hash-first"),
            _vector(second, "hash-second"),
            _vector(third, "hash-third", model_id="older-model"),
        ],
    )

    all_rows = store.signatures(USER, MODEL)
    assert all_rows == {first: "hash-first", second: "hash-second"}
    assert store.signatures(USER, MODEL, [first]) == {first: "hash-first"}
    assert store.signatures(USER, MODEL, [first, uuid4()]) == {
        first: "hash-first"
    }
    assert store.signatures(USER, MODEL, []) == {}
    assert store.signatures(USER, "missing-model") == {}


def test_sidecar_signatures_exclude_vectors_and_other_models(
    tmp_path: Path,
) -> None:
    store = SqliteSidecarStore(tmp_path / "library.assistant-index.sqlite")
    _assert_signatures(store)


def test_sql_store_signatures_exclude_vectors_and_other_models() -> None:
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    metadata.create_all(engine)
    store = SqlRetrievalStore(sessionmaker(bind=engine, expire_on_commit=False))
    _assert_signatures(store)
