"""Review submission, preview, history, and statistics orchestration."""

from __future__ import annotations

import logging
from dataclasses import replace
from datetime import datetime
from uuid import UUID, uuid4

from fsrs_core.application.review_service import ReviewService as CoreReviewService
from fsrs_core.application.stats_service import StatsService
from fsrs_core.domain.dto import ReviewPreview
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.enums import Rating, State
from fsrs_core.kernel.ids import CardId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay
from fsrs_core.ports.scheduler_engine import SchedulerEngine
from fsrs_core.ports.unit_of_work import UnitOfWorkFactory

from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.sessions.errors import (
    SessionItemNotFound,
    SessionItemNotPlanned,
    SessionNotActive,
    SessionNotFound,
)
from fsrs_cards_api.modules.sessions.ports import (
    SessionReviewFactory,
    SessionUnitOfWork,
    SessionUnitOfWorkFactory,
)
from fsrs_cards_api.modules.sessions.service import SessionService

from .errors import PresentationConflict, PresentationNotAnswered
from .models import ReviewSubmission, StatsReport, SubmitReviewCommand
from .ports import StalenessNotifier
from .presentation_service import PresentationService

logger = logging.getLogger(__name__)


class ReviewSubmissionService:
    def __init__(
        self,
        *,
        fsrs_unit_of_work: UnitOfWorkFactory,
        session_unit_of_work: SessionUnitOfWorkFactory,
        session_review_factory: SessionReviewFactory,
        engine: SchedulerEngine,
        content: ContentService,
        sessions: SessionService,
        presentations: PresentationService,
        clock: Clock,
        staleness: StalenessNotifier | None = None,
    ) -> None:
        self._fsrs_uow = fsrs_unit_of_work
        self._session_uow = session_unit_of_work
        self._session_review_factory = session_review_factory
        self._engine = engine
        self._content = content
        self._sessions = sessions
        self._presentations = presentations
        self._clock = clock
        self._staleness = staleness
        self._stats = StatsService(fsrs_unit_of_work, clock)

    # -- submission --------------------------------------------------------

    def _preflight(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
    ) -> tuple[bool, ReviewLogId, str, datetime]:
        with self._session_uow() as uow:
            session = uow.sessions.get(user_id, command.session_id)
            if session is None:
                raise SessionNotFound(command.session_id)
            item = uow.session_items.find_for_card(
                user_id,
                session.id,
                CardId(command.card_id),
            )
            if item is None:
                raise SessionItemNotFound(command.card_id)
            supplied_log = (
                ReviewLogId(command.review_log_id)
                if command.review_log_id is not None
                else None
            )
            retry = (
                item.status == "reviewed"
                and supplied_log is not None
                and item.log_id == supplied_log
            )
            if not retry and session.status != "active":
                raise SessionNotActive(session.status)
            if item.status != "planned" and not retry:
                raise SessionItemNotPlanned(item.id)
            source_kind = item.source_kind
            original_due = item.original_due
        return retry, supplied_log or ReviewLogId(uuid4()), source_kind, original_due

    def submit(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
    ) -> ReviewSubmission:
        _retry, log_id, source_kind, original_due = self._preflight(
            user_id,
            command,
        )
        if command.presentation_id is not None:
            presentation = self._presentations.get(
                user_id,
                command.presentation_id,
            )
            if presentation.card_id != command.card_id:
                raise PresentationConflict("presentation belongs to another card")
            if presentation.answered_at is None:
                raise PresentationNotAnswered()
            if (
                presentation.review_log_id is not None
                and presentation.review_log_id != log_id
            ):
                raise PresentationConflict("presentation is linked to another review")
        review_at = command.at or self._clock.now_utc()
        deck_override = self._content.deck_retention_override(
            user_id,
            command.card_id,
        )

        def hook(uow: SessionUnitOfWork) -> None:
            item = uow.session_items.find_for_card(
                user_id,
                command.session_id,
                CardId(command.card_id),
            )
            if item is None:
                raise SessionItemNotFound(command.card_id)
            if not uow.session_items.mark_reviewed(
                user_id,
                item.id,
                log_id=log_id,
                reviewed_at=review_at,
            ):
                raise SessionItemNotPlanned(item.id)
            if command.presentation_id is not None and not (
                uow.presentation_links.link_review_log(
                    user_id,
                    command.presentation_id,
                    log_id=log_id,
                    linked_at=review_at,
                )
            ):
                raise PresentationConflict("presentation could not be linked")
            session = uow.sessions.get(user_id, command.session_id)
            if session is not None and session.status == "active":
                counts = uow.session_items.counts(user_id, command.session_id)
                if counts.planned == 0:
                    uow.sessions.save(
                        user_id,
                        replace(
                            session,
                            status="ended",
                            ended_reason="completed",
                            ended_at=review_at,
                            updated_at=review_at,
                        ),
                    )

        factory = self._session_review_factory.with_hook(
            hook,
            bypass_claims=source_kind in ("ahead", "filtered"),
        )
        service = CoreReviewService(factory, self._engine, self._clock)
        result = service.submit(
            user_id,
            CardId(command.card_id),
            Rating(command.rating),
            expected_version=command.expected_version,
            at=review_at,
            duration_ms=command.duration_ms,
            review_log_id=log_id,
            deck_retention_override=deck_override,
        )
        if source_kind in ("ahead", "filtered") and not _retry:
            self._ensure_item_linked(
                user_id,
                command,
                log_id=log_id,
                review_at=review_at,
            )
        if self._staleness is not None and source_kind in ("ahead", "filtered"):
            try:
                self._staleness.on_review(
                    user_id,
                    command.card_id,
                    source_kind,
                    original_due,
                    review_at,
                )
            except Exception:  # noqa: BLE001 - never fail a committed review
                logger.exception("Plan staleness check failed after review")
        if result.log.rating is Rating.AGAIN and result.log.state_before is State.REVIEW:
            try:
                self._content.apply_leech_action(
                    user_id,
                    command.card_id,
                    lapses=result.card.lapses,
                )
            except Exception:  # noqa: BLE001 - never fail a committed review
                logger.exception("Leech action failed after review")
        state = self._sessions.get_session_state(user_id, command.session_id)
        return ReviewSubmission(result=result, state=state)

    def _ensure_item_linked(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        *,
        log_id: ReviewLogId,
        review_at: datetime,
    ) -> None:
        """Recover the item link if an idempotent log pre-existed the commit."""
        with self._session_uow() as uow:
            item = uow.session_items.find_for_card(
                user_id,
                command.session_id,
                CardId(command.card_id),
            )
            if item is None or item.status != "planned":
                return
            if not uow.session_items.mark_reviewed(
                user_id,
                item.id,
                log_id=log_id,
                reviewed_at=review_at,
            ):
                return
            if command.presentation_id is not None:
                uow.presentation_links.link_review_log(
                    user_id,
                    command.presentation_id,
                    log_id=log_id,
                    linked_at=review_at,
                )
            session = uow.sessions.get(user_id, command.session_id)
            if session is not None and session.status == "active":
                counts = uow.session_items.counts(user_id, command.session_id)
                if counts.planned == 0:
                    uow.sessions.save(
                        user_id,
                        replace(
                            session,
                            status="ended",
                            ended_reason="completed",
                            ended_at=review_at,
                            updated_at=review_at,
                        ),
                    )
            uow.commit()

    # -- preview and history ----------------------------------------------

    def preview(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        at: datetime | None = None,
    ) -> ReviewPreview:
        deck_override = self._content.deck_retention_override(user_id, card_id)
        service = CoreReviewService(self._fsrs_uow, self._engine, self._clock)
        return service.preview(
            user_id,
            CardId(card_id),
            at=at,
            deck_retention_override=deck_override,
        )

    def history(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        limit: int = 50,
    ) -> tuple[ReviewLog, ...]:
        with self._fsrs_uow() as uow:
            logs = uow.review_logs.list_for_card(
                user_id,
                CardId(card_id),
                ascending=False,
                limit=max(1, min(limit, 200)),
            )
            return tuple(logs)

    # -- statistics --------------------------------------------------------

    def stats_summary(
        self,
        user_id: UserId,
        *,
        from_day: StudyDay | None = None,
        to_day: StudyDay | None = None,
    ) -> StatsReport:
        summary = self._stats.summary(
            user_id,
            from_day=from_day,
            to_day=to_day,
        )
        with self._session_uow() as uow:
            breakdown = dict(
                uow.session_items.breakdown(
                    user_id,
                    from_day=summary.retention.from_day,
                    to_day=summary.retention.to_day,
                )
            )
        return StatsReport(summary=summary, kind_breakdown=breakdown)
