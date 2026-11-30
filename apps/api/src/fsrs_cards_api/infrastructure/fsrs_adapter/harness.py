"""A ``StoreHarness`` for running the fsrs-full contract suite against SQLite."""

from __future__ import annotations

from datetime import datetime
from uuid import uuid4

from fsrs_core.kernel.clock import Clock, SystemClock
from fsrs_core.kernel.ids import UserId
from fsrs_core.ports.unit_of_work import UnitOfWork
from sqlalchemy import delete, insert
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.statistics.models import statistics_review_buckets

from .models import cards, presets, review_logs, user_settings
from .unit_of_work import SqlUnitOfWork


class SqlStoreHarness:
    """Provide ``reset``/``new_user``/``uow`` for ``run_store_contract``."""

    def __init__(
        self,
        session_factory: sessionmaker[Session],
        *,
        clock: Clock | None = None,
    ) -> None:
        self._session_factory = session_factory
        self._clock = clock or SystemClock()

    def reset(self) -> None:
        with self._session_factory() as session:
            # Children first; foreign keys are enforced on every connection.
            # Appended reviews maintain the statistics projection, so its
            # buckets must clear before the user they belong to.
            session.execute(delete(statistics_review_buckets))
            session.execute(delete(review_logs))
            session.execute(delete(cards))
            session.execute(delete(user_settings))
            session.execute(delete(presets))
            session.execute(delete(users))
            session.commit()

    def new_user(self) -> UserId:
        user_id = UserId(uuid4())
        now: datetime = self._clock.now_utc()
        with self._session_factory() as session:
            session.execute(
                insert(users).values(
                    user_id=user_id,
                    display_name=f"Contract user {user_id}",
                    is_local=False,
                    created_at=now,
                    updated_at=now,
                )
            )
            session.commit()
        return user_id

    def uow(self) -> UnitOfWork:
        return SqlUnitOfWork(self._session_factory)
