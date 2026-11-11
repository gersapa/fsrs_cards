"""One transaction over the companion media database."""

from __future__ import annotations

from typing import Self

from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.modules.media.ports import MediaRepository

from .blobs import MediaBlobStore
from .repositories import SqlMediaRepository


class SqlMediaUnitOfWork:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        blob_store: MediaBlobStore | None = None,
    ) -> None:
        self._session = session_factory()
        self._finished = False
        self.media: MediaRepository = SqlMediaRepository(
            self._session,
            blob_store,
        )

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *exc: object) -> None:
        try:
            if not self._finished:
                self._session.rollback()
        finally:
            self._session.close()
            self._finished = True

    def commit(self) -> None:
        self._session.commit()
        self._finished = True

    def rollback(self) -> None:
        self._session.rollback()
        self._finished = False


class SqlMediaUnitOfWorkFactory:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        blob_store: MediaBlobStore | None = None,
    ) -> None:
        self._session_factory = session_factory
        self._blob_store = blob_store

    def __call__(self) -> SqlMediaUnitOfWork:
        return SqlMediaUnitOfWork(self._session_factory, self._blob_store)
