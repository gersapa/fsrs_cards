"""One transaction spanning content tables and the assistant proposal store.

The content unit of work already exposes every note/card repository on one
session. This subclass adds the proposal repository to the same session, so
approving a batch creates its notes and records the applied status in one
transaction.
"""

from __future__ import annotations

from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.content.unit_of_work import SqlContentUnitOfWork
from fsrs_cards_api.modules.assistant.ports import ProposalRepository

from .repositories import SqlProposalRepository


class SqlAssistantUnitOfWork(SqlContentUnitOfWork):
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        super().__init__(session_factory)
        self.proposals: ProposalRepository = SqlProposalRepository(self._session)


class SqlAssistantUnitOfWorkFactory:
    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def __call__(self) -> SqlAssistantUnitOfWork:
        return SqlAssistantUnitOfWork(self._session_factory)
