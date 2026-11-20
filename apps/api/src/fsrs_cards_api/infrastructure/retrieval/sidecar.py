"""Derived SQLite vector cache stored beside the portable library file.

The sidecar is not canonical data. It is created on demand, excluded from
backups, and can be deleted and rebuilt at any time.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

import numpy as np
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.retrieval.models import StoredVector

_SCHEMA = """
CREATE TABLE IF NOT EXISTS retrieval_documents (
    user_id TEXT NOT NULL,
    note_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    vector BLOB NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, note_id, model_id)
)
"""


class SqliteSidecarStore:
    def __init__(self, path: Path) -> None:
        self._path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with sqlite3.connect(path) as connection:
            connection.execute(_SCHEMA)

    @property
    def path(self) -> Path:
        return self._path

    def _connect(self) -> sqlite3.Connection:
        return sqlite3.connect(self._path)

    def signatures(
        self,
        user_id: UserId,
        model_id: str,
        note_ids: Sequence[UUID] | None = None,
    ) -> Mapping[UUID, str]:
        if note_ids is not None and not note_ids:
            return {}
        base = (
            "SELECT note_id, content_hash FROM retrieval_documents "
            "WHERE user_id = ? AND model_id = ?"
        )
        with self._connect() as connection:
            if note_ids is None:
                rows = connection.execute(
                    base, (str(user_id), model_id)
                ).fetchall()
            else:
                rows = []
                for start in range(0, len(note_ids), 500):
                    chunk = note_ids[start : start + 500]
                    placeholders = ", ".join("?" for _ in chunk)
                    rows.extend(
                        connection.execute(
                            f"{base} AND note_id IN ({placeholders})",
                            (
                                str(user_id),
                                model_id,
                                *(str(note_id) for note_id in chunk),
                            ),
                        ).fetchall()
                    )
        return {UUID(str(row[0])): str(row[1]) for row in rows}

    def vectors(
        self,
        user_id: UserId,
        model_id: str,
    ) -> Mapping[UUID, StoredVector]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT note_id, content_hash, vector, model_id "
                "FROM retrieval_documents WHERE user_id = ? AND model_id = ?",
                (str(user_id), model_id),
            ).fetchall()
        return {
            UUID(str(row[0])): StoredVector(
                note_id=UUID(str(row[0])),
                content_hash=str(row[1]),
                vector=np.frombuffer(row[2], dtype=np.float32),
                model_id=str(row[3]),
            )
            for row in rows
        }

    def upsert(
        self,
        user_id: UserId,
        vectors: Sequence[StoredVector],
    ) -> None:
        if not vectors:
            return
        now = datetime.now(UTC).isoformat()
        with self._connect() as connection:
            connection.executemany(
                "INSERT OR REPLACE INTO retrieval_documents "
                "(user_id, note_id, model_id, content_hash, vector, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                [
                    (
                        str(user_id),
                        str(vector.note_id),
                        vector.model_id,
                        vector.content_hash,
                        np.asarray(vector.vector, dtype=np.float32).tobytes(),
                        now,
                    )
                    for vector in vectors
                ],
            )

    def clear(self, user_id: UserId) -> None:
        with self._connect() as connection:
            connection.execute(
                "DELETE FROM retrieval_documents WHERE user_id = ?",
                (str(user_id),),
            )

    def delete_notes(self, user_id: UserId, note_ids: Sequence[UUID]) -> int:
        if not note_ids:
            return 0
        deleted = 0
        with self._connect() as connection:
            for start in range(0, len(note_ids), 500):
                chunk = note_ids[start : start + 500]
                placeholders = ", ".join("?" for _ in chunk)
                cursor = connection.execute(
                    "DELETE FROM retrieval_documents "
                    f"WHERE user_id = ? AND note_id IN ({placeholders})",
                    (str(user_id), *(str(note_id) for note_id in chunk)),
                )
                deleted += int(cursor.rowcount or 0)
        return deleted

    def prune_other_models(self, user_id: UserId, keep_model_id: str) -> int:
        with self._connect() as connection:
            cursor = connection.execute(
                "DELETE FROM retrieval_documents "
                "WHERE user_id = ? AND model_id != ?",
                (str(user_id), keep_model_id),
            )
            return int(cursor.rowcount)

    def count(self, user_id: UserId, model_id: str) -> int:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT COUNT(*) FROM retrieval_documents "
                "WHERE user_id = ? AND model_id = ?",
                (str(user_id), model_id),
            ).fetchone()
        return int(row[0]) if row is not None else 0
