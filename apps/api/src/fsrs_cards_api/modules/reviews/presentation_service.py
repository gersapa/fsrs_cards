"""Serve and answer multiple-choice card presentations."""

from __future__ import annotations

import random
from collections.abc import Callable
from dataclasses import replace
from uuid import UUID, uuid4

from fsrs_core.kernel.clock import Clock
from fsrs_core.kernel.ids import CardId, UserId

from fsrs_cards_api.modules.content.errors import CardDefinitionNotFound
from fsrs_cards_api.modules.content.models import CardContent
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.sessions.errors import (
    SessionItemNotPlanned,
    SessionNotActive,
    SessionNotFound,
)
from fsrs_cards_api.modules.sessions.ports import SessionUnitOfWorkFactory

from .errors import (
    InvalidPresentationOption,
    NotMultipleChoice,
    PresentationNotFound,
    PresentationStale,
)
from .models import (
    PresentationOptionRecord,
    PresentationOptionView,
    PresentationRecord,
    PresentationView,
)
from .presentation_ports import PresentationUnitOfWorkFactory
from .shuffle import shuffle_options


class PresentationService:
    def __init__(
        self,
        unit_of_work: PresentationUnitOfWorkFactory,
        sessions: SessionUnitOfWorkFactory,
        content: ContentService,
        clock: Clock,
        rng_factory: Callable[[], random.Random] = random.Random,
    ) -> None:
        self._uow = unit_of_work
        self._sessions = sessions
        self._content = content
        self._clock = clock
        self._rng_factory = rng_factory

    def _content_for(self, user_id: UserId, card_id: UUID) -> CardContent | None:
        return self._content.card_contents(user_id, (CardId(card_id),)).get(
            CardId(card_id)
        )

    def _require_content(self, user_id: UserId, card_id: UUID) -> CardContent:
        content = self._content_for(user_id, card_id)
        if content is None:
            raise CardDefinitionNotFound(card_id)
        if content.note_type != "multiple_choice":
            raise NotMultipleChoice()
        return content

    def _view(
        self,
        record: PresentationRecord,
        content: CardContent,
        *,
        revealed: bool,
    ) -> PresentationView:
        return PresentationView(
            presentation_id=record.id,
            card_id=record.card_id,
            note_id=content.note_id,
            question=content.question,
            options=tuple(
                PresentationOptionView(
                    option_id=option.option_id,
                    text=option.text,
                    display_position=option.display_position,
                    is_correct=option.is_correct if revealed else None,
                )
                for option in record.options
            ),
            selected_option_id=record.selected_option_id,
            is_correct=record.is_correct,
            served_at=record.served_at,
            answered_at=record.answered_at,
            review_log_id=record.review_log_id,
        )

    def _validate_session(
        self,
        user_id: UserId,
        session_id: UUID,
        card_id: UUID,
    ) -> None:
        with self._sessions() as uow:
            session = uow.sessions.get(user_id, session_id)
            if session is None:
                raise SessionNotFound(session_id)
            if session.status != "active":
                raise SessionNotActive(session.status)
            item = uow.session_items.find_for_card(
                user_id,
                session.id,
                CardId(card_id),
            )
            if item is None:
                raise SessionItemNotPlanned(card_id)
            if item.status != "planned":
                raise SessionItemNotPlanned(item.id)

    def serve(
        self,
        user_id: UserId,
        card_id: UUID,
        session_id: UUID,
    ) -> PresentationView:
        self._validate_session(user_id, session_id, card_id)
        content = self._require_content(user_id, card_id)
        now = self._clock.now_utc()
        with self._uow() as uow:
            previous = uow.presentations.previous_completed(user_id, card_id)
            option_ids = [option.option_id for option in content.options]
            previous_positions = (
                {
                    option.option_id: option.display_position
                    for option in previous.options
                }
                if previous is not None
                else {}
            )
            order = shuffle_options(
                option_ids,
                previous_positions,
                self._rng_factory(),
            )
            by_id = {option.option_id: option for option in content.options}
            record = PresentationRecord(
                id=uuid4(),
                user_id=user_id,
                card_id=card_id,
                review_log_id=None,
                created_at=now,
                served_at=now,
                answered_at=None,
                selected_option_id=None,
                is_correct=None,
                options=tuple(
                    PresentationOptionRecord(
                        option_id=option_id,
                        display_position=position,
                        text=by_id[option_id].text,
                        is_correct=by_id[option_id].is_correct,
                    )
                    for position, option_id in enumerate(order)
                ),
            )
            uow.presentations.add(user_id, record)
            uow.commit()
        return self._view(record, content, revealed=False)

    def get(self, user_id: UserId, presentation_id: UUID) -> PresentationView:
        with self._uow() as uow:
            record = uow.presentations.get(user_id, presentation_id)
        if record is None:
            raise PresentationNotFound(presentation_id)
        content = self._content_for(user_id, record.card_id)
        if content is None:
            raise PresentationNotFound(presentation_id)
        return self._view(
            record,
            content,
            revealed=record.answered_at is not None,
        )

    def answer(
        self,
        user_id: UserId,
        presentation_id: UUID,
        *,
        selected_option_id: UUID,
    ) -> PresentationView:
        with self._uow() as uow:
            record = uow.presentations.get(user_id, presentation_id)
        if record is None:
            raise PresentationNotFound(presentation_id)
        content = self._content_for(user_id, record.card_id)
        if content is None:
            raise PresentationNotFound(presentation_id)
        if record.answered_at is not None:
            return self._view(record, content, revealed=True)

        if self._content.note_options_changed_since(
            user_id,
            content.note_id,
            record.served_at,
        ):
            raise PresentationStale()

        selected = next(
            (option for option in record.options if option.option_id == selected_option_id),
            None,
        )
        if selected is None:
            raise InvalidPresentationOption()

        now = self._clock.now_utc()
        with self._uow() as uow:
            updated = uow.presentations.answer(
                user_id,
                presentation_id,
                selected_option_id=selected_option_id,
                is_correct=selected.is_correct,
                answered_at=now,
            )
            uow.commit()
        if not updated:
            return self.get(user_id, presentation_id)
        answered = replace(
            record,
            selected_option_id=selected_option_id,
            is_correct=selected.is_correct,
            answered_at=now,
        )
        return self._view(answered, content, revealed=True)
