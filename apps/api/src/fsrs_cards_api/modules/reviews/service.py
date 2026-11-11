"""Review submission, preview, history, and statistics orchestration."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime
from uuid import UUID, uuid4

from fsrs_core.application.review_service import ReviewService as CoreReviewService
from fsrs_core.application.stats_service import StatsService
from fsrs_core.domain.dto import ReviewPreview, ReviewResult
from fsrs_core.domain.review_log import ReviewLog
from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.enums import Rating, State
from fsrs_core.kernel.errors import CardNotFound, FsrsCoreError
from fsrs_core.kernel.ids import CardId, ReviewLogId, UserId
from fsrs_core.kernel.study_day import StudyDay
from fsrs_core.ports.scheduler_engine import SchedulerEngine
from fsrs_core.ports.unit_of_work import UnitOfWorkFactory

from fsrs_cards_api.modules.content.errors import (
    CardDefinitionNotFound,
    CardSuspended,
)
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
from fsrs_cards_api.shared.generation import library_generation

from .errors import PresentationConflict, PresentationNotAnswered
from .models import (
    HistoryRescheduleItem,
    ReviewSubmission,
    StatsReport,
    SubmitReviewCommand,
)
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
        session_id: UUID,
        command: SubmitReviewCommand,
    ) -> tuple[bool, ReviewLogId, str, datetime]:
        with self._session_uow() as uow:
            session = uow.sessions.get(user_id, session_id)
            if session is None:
                raise SessionNotFound(session_id)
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

    def _validate_presentation(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        log_id: ReviewLogId,
    ) -> None:
        if command.presentation_id is None:
            return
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

    def submit(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
    ) -> ReviewSubmission:
        if command.session_id is None:
            return self._submit_stream(user_id, command)
        return self._submit_in_session(
            user_id,
            command,
            session_id=command.session_id,
        )

    def _submit_in_session(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        *,
        session_id: UUID,
    ) -> ReviewSubmission:
        _retry, log_id, source_kind, original_due = self._preflight(
            user_id,
            session_id,
            command,
        )
        self._validate_presentation(user_id, command, log_id)
        review_at = command.at or self._clock.now_utc()
        deck_override = self._content.deck_retention_override(
            user_id,
            command.card_id,
        )

        def hook(uow: SessionUnitOfWork) -> None:
            item = uow.session_items.find_for_card(
                user_id,
                session_id,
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
            session = uow.sessions.get(user_id, session_id)
            if session is not None and session.status == "active":
                counts = uow.session_items.counts(user_id, session_id)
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
        # Captured before the commit: the post-review state can be patched only
        # when the cached state came from this exact generation.
        pre_generation = library_generation()
        result = self._submit_with_factory(
            user_id,
            command,
            factory=factory,
            log_id=log_id,
            review_at=review_at,
            deck_override=deck_override,
        )
        if source_kind in ("ahead", "filtered") and not _retry:
            self._ensure_item_linked(
                user_id,
                command,
                session_id=session_id,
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
        self._apply_leech(user_id, command, result)
        state = self._sessions.state_after_review(
            user_id,
            session_id,
            command.card_id,
            expected_generation=pre_generation,
        )
        return ReviewSubmission(result=result, state=state)

    def _submit_stream(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
    ) -> ReviewSubmission:
        """Submit a review with no session membership or source-kind tag."""
        log_id = (
            ReviewLogId(command.review_log_id)
            if command.review_log_id is not None
            else ReviewLogId(uuid4())
        )
        retry = False
        if command.review_log_id is not None:
            with self._fsrs_uow() as uow:
                retry = uow.review_logs.get(user_id, log_id) is not None
        if not retry:
            content = self._content.card_contents(
                user_id,
                (CardId(command.card_id),),
            ).get(CardId(command.card_id))
            if content is None:
                raise CardDefinitionNotFound(command.card_id)
            if self._content.is_card_suspended(user_id, command.card_id):
                raise CardSuspended(command.card_id)
        self._validate_presentation(user_id, command, log_id)
        review_at = command.at or self._clock.now_utc()
        deck_override = self._content.deck_retention_override(
            user_id,
            command.card_id,
        )

        def hook(uow: SessionUnitOfWork) -> None:
            if command.presentation_id is not None and not (
                uow.presentation_links.link_review_log(
                    user_id,
                    command.presentation_id,
                    log_id=log_id,
                    linked_at=review_at,
                )
            ):
                raise PresentationConflict("presentation could not be linked")

        factory = self._session_review_factory.with_hook(hook)
        result = self._submit_with_factory(
            user_id,
            command,
            factory=factory,
            log_id=log_id,
            review_at=review_at,
            deck_override=deck_override,
        )
        if command.presentation_id is not None and retry:
            self._ensure_presentation_linked(
                user_id,
                command,
                log_id=log_id,
                review_at=review_at,
            )
        self._apply_leech(user_id, command, result)
        return ReviewSubmission(result=result, state=None)

    def _submit_with_factory(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        *,
        factory: UnitOfWorkFactory,
        log_id: ReviewLogId,
        review_at: datetime,
        deck_override: float | None,
    ) -> ReviewResult:
        service = CoreReviewService(
            factory,
            self._engine,
            self._clock,
        )
        return service.submit(
            user_id,
            CardId(command.card_id),
            Rating(command.rating),
            expected_version=command.expected_version,
            at=review_at,
            duration_ms=command.duration_ms,
            review_log_id=log_id,
            deck_retention_override=deck_override,
        )

    # -- full-history reschedule -------------------------------------------

    def reschedule_from_history(
        self,
        user_id: UserId,
        card_ids: Sequence[UUID],
    ) -> list[HistoryRescheduleItem]:
        """Replay each card's full review history and save the replayed state.

        This is the native FSRS Helper-style reschedule. It never appends a
        review log and never writes ``card_schedule_changes``; the core service
        saves the replayed stability, difficulty, and due date with cas. Only
        review-state cards are eligible. The returned list preserves the input
        order and reports per-card outcomes, so one bad card does not abort the
        batch.
        """

        ids = tuple(dict.fromkeys(CardId(card_id) for card_id in card_ids))
        if not ids:
            return []

        active, suspended, buried = self._content.card_membership(user_id, ids)
        contexts = self._content.card_contexts(user_id, ids)
        service = CoreReviewService(self._fsrs_uow, self._engine, self._clock)
        items: list[HistoryRescheduleItem] = []

        for card_id in ids:
            if card_id not in active:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=None,
                        new_due=None,
                        old_stability=None,
                        new_stability=None,
                        old_difficulty=None,
                        new_difficulty=None,
                        message="Card is not active.",
                    )
                )
                continue
            if card_id in suspended:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=None,
                        new_due=None,
                        old_stability=None,
                        new_stability=None,
                        old_difficulty=None,
                        new_difficulty=None,
                        message="Card is suspended.",
                    )
                )
                continue
            if card_id in buried:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=None,
                        new_due=None,
                        old_stability=None,
                        new_stability=None,
                        old_difficulty=None,
                        new_difficulty=None,
                        message="Card is buried.",
                    )
                )
                continue

            with self._fsrs_uow() as uow:
                before = uow.cards.get(user_id, card_id)
            if before is None:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=None,
                        new_due=None,
                        old_stability=None,
                        new_stability=None,
                        old_difficulty=None,
                        new_difficulty=None,
                        message="Card was not found.",
                    )
                )
                continue
            if before.state is not State.REVIEW:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="skipped",
                        old_due=before.due,
                        new_due=None,
                        old_stability=before.stability,
                        new_stability=None,
                        old_difficulty=before.difficulty,
                        new_difficulty=None,
                        message="Only review-state cards are rescheduled.",
                    )
                )
                continue

            context = contexts.get(card_id)
            override = (
                context.deck_retention_override if context is not None else None
            )
            try:
                after = service.reschedule(
                    user_id,
                    card_id,
                    deck_retention_override=override,
                )
            except (CardNotFound, FsrsCoreError) as exc:
                items.append(
                    HistoryRescheduleItem(
                        card_id=card_id,
                        outcome="failed",
                        old_due=before.due,
                        new_due=None,
                        old_stability=before.stability,
                        new_stability=None,
                        old_difficulty=before.difficulty,
                        new_difficulty=None,
                        message=str(exc),
                    )
                )
                continue

            if after.due > before.due:
                outcome = "postponed"
            elif after.due < before.due:
                outcome = "advanced"
            else:
                outcome = "unchanged"
            items.append(
                HistoryRescheduleItem(
                    card_id=card_id,
                    outcome=outcome,
                    old_due=before.due,
                    new_due=after.due,
                    old_stability=before.stability,
                    new_stability=after.stability,
                    old_difficulty=before.difficulty,
                    new_difficulty=after.difficulty,
                )
            )

        return items

    def _apply_leech(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        result: ReviewResult,
    ) -> None:
        if result.log.rating is Rating.AGAIN and result.log.state_before is State.REVIEW:
            try:
                self._content.apply_leech_action(
                    user_id,
                    command.card_id,
                    lapses=result.card.lapses,
                )
            except Exception:  # noqa: BLE001 - never fail a committed review
                logger.exception("Leech action failed after review")

    def _ensure_presentation_linked(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        *,
        log_id: ReviewLogId,
        review_at: datetime,
    ) -> None:
        if command.presentation_id is None:
            return
        with self._session_uow() as uow:
            if uow.presentation_links.link_review_log(
                user_id,
                command.presentation_id,
                log_id=log_id,
                linked_at=review_at,
            ):
                uow.commit()

    def _ensure_item_linked(
        self,
        user_id: UserId,
        command: SubmitReviewCommand,
        *,
        session_id: UUID,
        log_id: ReviewLogId,
        review_at: datetime,
    ) -> None:
        """Recover the item link if an idempotent log pre-existed the commit."""
        with self._session_uow() as uow:
            item = uow.session_items.find_for_card(
                user_id,
                session_id,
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
            session = uow.sessions.get(user_id, session_id)
            if session is not None and session.status == "active":
                counts = uow.session_items.counts(user_id, session_id)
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
        total_reviews = sum(day.reviews for day in summary.workload.days)
        untagged = total_reviews - sum(breakdown.values())
        if untagged > 0:
            breakdown["normal"] = breakdown.get("normal", 0) + untagged
        return StatsReport(summary=summary, kind_breakdown=breakdown)
