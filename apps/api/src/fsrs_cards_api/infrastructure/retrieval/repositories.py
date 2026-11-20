"""SQL vector store for hosted PostgreSQL deployments."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from uuid import UUID

import numpy as np
from fsrs_core.kernel.ids import UserId
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.modules.retrieval.models import StoredVector

from .models import retrieval_documents


class SqlRetrievalStore:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def signatures(
        self,
        user_id: UserId,
        model_id: str,
        note_ids: Sequence[UUID] | None = None,
    ) -> Mapping[UUID, str]:
        if note_ids is not None and not note_ids:
            return {}
        statement = select(
            retrieval_documents.c.note_id,
            retrieval_documents.c.content_hash,
        ).where(
            retrieval_documents.c.user_id == user_id,
            retrieval_documents.c.model_id == model_id,
        )
        results: dict[UUID, str] = {}
        with self._session_factory() as session:
            if note_ids is None:
                rows = session.execute(statement).all()
            else:
                rows = []
                for start in range(0, len(note_ids), 500):
                    chunk = note_ids[start : start + 500]
                    rows.extend(
                        session.execute(
                            statement.where(
                                retrieval_documents.c.note_id.in_(chunk)
                            )
                        ).all()
                    )
        for row in rows:
            results[UUID(str(row[0]))] = str(row[1])
        return results

    def vectors(
        self,
        user_id: UserId,
        model_id: str,
    ) -> Mapping[UUID, StoredVector]:
        with self._session_factory() as session:
            rows = session.execute(
                select(
                    retrieval_documents.c.note_id,
                    retrieval_documents.c.content_hash,
                    retrieval_documents.c.vector,
                    retrieval_documents.c.model_id,
                ).where(
                    retrieval_documents.c.user_id == user_id,
                    retrieval_documents.c.model_id == model_id,
                )
            ).all()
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
        now = datetime.now(UTC)
        with self._session_factory() as session:
            for vector in vectors:
                session.execute(
                    delete(retrieval_documents).where(
                        retrieval_documents.c.user_id == user_id,
                        retrieval_documents.c.note_id == vector.note_id,
                        retrieval_documents.c.model_id == vector.model_id,
                    )
                )
                session.execute(
                    retrieval_documents.insert().values(
                        user_id=user_id,
                        note_id=vector.note_id,
                        model_id=vector.model_id,
                        content_hash=vector.content_hash,
                        vector=np.asarray(
                            vector.vector,
                            dtype=np.float32,
                        ).tobytes(),
                        updated_at=now,
                    )
                )
            session.commit()

    def clear(self, user_id: UserId) -> None:
        with self._session_factory() as session:
            session.execute(
                delete(retrieval_documents).where(
                    retrieval_documents.c.user_id == user_id
                )
            )
            session.commit()

    def delete_notes(self, user_id: UserId, note_ids: Sequence[UUID]) -> int:
        if not note_ids:
            return 0
        deleted = 0
        with self._session_factory() as session:
            for start in range(0, len(note_ids), 500):
                chunk = note_ids[start : start + 500]
                result = session.execute(
                    delete(retrieval_documents).where(
                        retrieval_documents.c.user_id == user_id,
                        retrieval_documents.c.note_id.in_(chunk),
                    )
                )
                deleted += int(getattr(result, "rowcount", 0) or 0)
            session.commit()
        return deleted

    def prune_other_models(self, user_id: UserId, keep_model_id: str) -> int:
        with self._session_factory() as session:
            result = session.execute(
                delete(retrieval_documents).where(
                    retrieval_documents.c.user_id == user_id,
                    retrieval_documents.c.model_id != keep_model_id,
                )
            )
            session.commit()
            return max(0, int(getattr(result, "rowcount", 0)))

    def count(self, user_id: UserId, model_id: str) -> int:
        with self._session_factory() as session:
            rows = session.execute(
                select(retrieval_documents.c.note_id).where(
                    retrieval_documents.c.user_id == user_id,
                    retrieval_documents.c.model_id == model_id,
                )
            ).all()
        return len(rows)
