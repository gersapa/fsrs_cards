"""Presentation unit of work."""

from __future__ import annotations

from typing import Self

from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.modules.reviews.presentation_ports import PresentationRepository

from .repositories import SqlPresentationRepository


class SqlPresentationUnitOfWork:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session = session_factory()
        self._finished = False
        self.presentations: PresentationRepository = SqlPresentationRepository(
            self._session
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


class SqlPresentationUnitOfWorkFactory:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def __call__(self) -> SqlPresentationUnitOfWork:
        return SqlPresentationUnitOfWork(self._session_factory)
