"""SQLAlchemy repositories for authored content and app-owned metadata."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from dataclasses import replace
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from fsrs_core.kernel.enums import State
from fsrs_core.kernel.ids import CardId, UserId
from sqlalchemy import and_, case, delete, func, insert, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.fsrs_adapter.errors import (
    describe,
    unique_conflict_columns,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, review_logs
from fsrs_cards_api.modules.content.errors import (
    ContentError,
    DuplicateName,
    InvalidNote,
    InvalidPriority,
)
from fsrs_cards_api.modules.content.models import (
    CardDefinition,
    Deck,
    Group,
    Note,
    NoteOption,
    NoteType,
    PresetOptimization,
    PresetOptions,
    PriorityLabel,
    TagSummary,
    WeightProfile,
)
from fsrs_cards_api.modules.content.ports import Cursor

from .mappers import (
    card_definition_from_row,
    card_definition_to_values,
    deck_from_row,
    deck_to_values,
    group_from_row,
    group_to_values,
    note_from_row,
    note_to_values,
    note_type_from_rows,
    option_from_row,
    option_to_values,
    priority_label_from_row,
    weight_profile_from_row,
    weight_profile_to_values,
)
from .models import (
    card_burials,
    card_definitions,
    card_flags,
    card_priorities,
    card_suspensions,
    card_templates,
    decks,
    group_members,
    groups,
    note_options,
    note_tags,
    note_type_fields,
    note_types,
    notes,
    preset_optimizations,
    preset_options,
    priority_labels,
    retention_options,
    tags,
    weight_profile_decks,
    weight_profiles,
)

PRIORITY_DEFAULT = 3


def _raise_storage_error(exc: IntegrityError) -> None:
    raise InvalidNote(describe(exc)) from exc


class SqlNoteTypeRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def _assemble(self) -> Sequence[NoteType]:
        base_rows = self._session.execute(
            select(note_types).order_by(note_types.c.key)
        ).mappings().all()
        field_rows = self._session.execute(
            select(note_type_fields).order_by(
                note_type_fields.c.note_type_id,
                note_type_fields.c.ordinal,
            )
        ).mappings().all()
        template_rows = self._session.execute(
            select(card_templates).order_by(
                card_templates.c.note_type_id,
                card_templates.c.ordinal,
            )
        ).mappings().all()
        fields_by_type: dict[UUID, list[dict[str, object]]] = {}
        for row in field_rows:
            fields_by_type.setdefault(row["note_type_id"], []).append(dict(row))
        templates_by_type: dict[UUID, list[dict[str, object]]] = {}
        for row in template_rows:
            templates_by_type.setdefault(row["note_type_id"], []).append(dict(row))
        return tuple(
            note_type_from_rows(
                row,
                fields_by_type.get(row["note_type_id"], []),
                templates_by_type.get(row["note_type_id"], []),
            )
            for row in base_rows
        )

    def list_all(self) -> Sequence[NoteType]:
        return self._assemble()

    def get_by_key(self, key: str) -> NoteType | None:
        for note_type in self._assemble():
            if note_type.key == key:
                return note_type
        return None


class SqlDeckRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get(self, user_id: UserId, deck_id: UUID) -> Deck | None:
        row = self._session.execute(
            select(decks).where(
                decks.c.user_id == user_id,
                decks.c.deck_id == deck_id,
            )
        ).mappings().first()
        return deck_from_row(row) if row is not None else None

    def list_for_user(
        self,
        user_id: UserId,
        *,
        include_deleted: bool = False,
    ) -> Sequence[Deck]:
        conditions = [decks.c.user_id == user_id]
        if not include_deleted:
            conditions.append(decks.c.deleted_at.is_(None))
        rows = self._session.execute(
            select(decks)
            .where(*conditions)
            .order_by(decks.c.position, decks.c.created_at, decks.c.deck_id)
        ).mappings()
        return tuple(deck_from_row(row) for row in rows)

    def add(self, user_id: UserId, deck: Deck) -> None:
        if deck.user_id != user_id:
            raise InvalidNote("deck does not belong to this user")
        try:
            self._session.execute(insert(decks).values(**deck_to_values(deck)))
        except IntegrityError as exc:
            _raise_storage_error(exc)

    def save(self, user_id: UserId, deck: Deck) -> None:
        if deck.user_id != user_id:
            raise InvalidNote("deck does not belong to this user")
        self._session.execute(
            update(decks)
            .where(decks.c.user_id == user_id, decks.c.deck_id == deck.id)
            .values(**deck_to_values(deck))
        )

    def list_ancestors(self, user_id: UserId, deck_id: UUID) -> Sequence[Deck]:
        chain: list[Deck] = []
        seen: set[UUID] = set()
        current_id: UUID | None = deck_id
        while current_id is not None and current_id not in seen and len(chain) < 100:
            seen.add(current_id)
            deck = self.get(user_id, current_id)
            if deck is None:
                break
            chain.append(deck)
            current_id = deck.parent_id
        return tuple(chain)

    def count_active_children(self, user_id: UserId, deck_id: UUID) -> int:
        return int(
            self._session.execute(
                select(func.count())
                .select_from(decks)
                .where(
                    decks.c.user_id == user_id,
                    decks.c.parent_deck_id == deck_id,
                    decks.c.deleted_at.is_(None),
                )
            ).scalar_one()
        )

    def max_position(self, user_id: UserId, parent_id: UUID | None) -> int:
        condition = (
            decks.c.parent_deck_id.is_(None)
            if parent_id is None
            else decks.c.parent_deck_id == parent_id
        )
        value = self._session.execute(
            select(func.max(decks.c.position)).where(
                decks.c.user_id == user_id,
                condition,
            )
        ).scalar_one_or_none()
        return -1 if value is None else int(value)


class SqlNoteRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def _row(self, user_id: UserId, note_id: UUID, *, include_deleted: bool) -> dict[str, object] | None:
        conditions = [notes.c.user_id == user_id, notes.c.note_id == note_id]
        if not include_deleted:
            conditions.append(notes.c.deleted_at.is_(None))
        row = self._session.execute(
            select(notes, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(*conditions)
        ).mappings().first()
        return dict(row) if row is not None else None

    def get(
        self,
        user_id: UserId,
        note_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> Note | None:
        row = self._row(user_id, note_id, include_deleted=include_deleted)
        if row is None:
            return None
        return note_from_row(row, str(row["key"]))

    def list_for_user(
        self,
        user_id: UserId,
        *,
        deck_id: UUID | None,
        limit: int,
        cursor: Cursor | None = None,
    ) -> Sequence[Note]:
        if limit <= 0:
            return ()
        conditions = [
            notes.c.user_id == user_id,
            notes.c.deleted_at.is_(None),
        ]
        if deck_id is not None:
            conditions.append(notes.c.deck_id == deck_id)
        if cursor is not None:
            cursor_time, cursor_id = cursor
            conditions.append(
                or_(
                    notes.c.created_at < cursor_time,
                    and_(notes.c.created_at == cursor_time, notes.c.note_id < cursor_id),
                )
            )
        rows = self._session.execute(
            select(notes, note_types.c.key)
            .join(note_types, note_types.c.note_type_id == notes.c.note_type_id)
            .where(*conditions)
            .order_by(notes.c.created_at.desc(), notes.c.note_id.desc())
            .limit(limit)
        ).mappings()
        return tuple(note_from_row(row, str(row["key"])) for row in rows)

    def add(self, user_id: UserId, note: Note) -> None:
        if note.user_id != user_id:
            raise InvalidNote("note does not belong to this user")
        try:
            self._session.execute(insert(notes).values(**note_to_values(note)))
        except IntegrityError as exc:
            _raise_storage_error(exc)

    def save(self, user_id: UserId, note: Note) -> None:
        if note.user_id != user_id:
            raise InvalidNote("note does not belong to this user")
        self._session.execute(
            update(notes)
            .where(notes.c.user_id == user_id, notes.c.note_id == note.id)
            .values(**note_to_values(note))
        )


class SqlNoteOptionRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def list_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
        *,
        include_deleted: bool = False,
    ) -> Sequence[NoteOption]:
        conditions = [
            note_options.c.user_id == user_id,
            note_options.c.note_id == note_id,
        ]
        if not include_deleted:
            conditions.append(note_options.c.deleted_at.is_(None))
        rows = self._session.execute(
            select(note_options)
            .where(*conditions)
            .order_by(note_options.c.position)
        ).mappings()
        return tuple(option_from_row(row) for row in rows)

    def add(self, user_id: UserId, option: NoteOption) -> None:
        if option.user_id != user_id:
            raise InvalidNote("option does not belong to this user")
        try:
            self._session.execute(
                insert(note_options).values(**option_to_values(option))
            )
        except IntegrityError as exc:
            _raise_storage_error(exc)

    def save(self, user_id: UserId, option: NoteOption) -> None:
        if option.user_id != user_id:
            raise InvalidNote("option does not belong to this user")
        self._session.execute(
            update(note_options)
            .where(
                note_options.c.user_id == user_id,
                note_options.c.option_id == option.id,
            )
            .values(**option_to_values(option))
        )

    def max_updated_at(self, user_id: UserId, note_id: UUID) -> datetime | None:
        value = self._session.execute(
            select(func.max(note_options.c.updated_at)).where(
                note_options.c.user_id == user_id,
                note_options.c.note_id == note_id,
            )
        ).scalar_one_or_none()
        return value


class SqlTagRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def ensure(
        self,
        user_id: UserId,
        names: Sequence[str],
        *,
        now: datetime,
    ) -> Sequence[tuple[str, UUID]]:
        result: list[tuple[str, UUID]] = []
        seen: set[str] = set()
        for raw in names:
            name = raw.strip().lower()
            if not name:
                raise InvalidNote("tags must not be empty")
            if len(name) > 64:
                raise InvalidNote("tags must be at most 64 characters")
            if name in seen:
                continue
            seen.add(name)
            existing = self._session.execute(
                select(tags.c.tag_id).where(
                    tags.c.user_id == user_id,
                    tags.c.name == name,
                )
            ).scalar_one_or_none()
            if existing is None:
                tag_id = uuid4()
                self._session.execute(
                    insert(tags).values(
                        tag_id=tag_id,
                        user_id=user_id,
                        name=name,
                        created_at=now,
                    )
                )
                result.append((name, tag_id))
            else:
                result.append((name, existing))
        return tuple(result)

    def set_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
        tag_ids: Collection[UUID],
    ) -> None:
        self._session.execute(
            delete(note_tags).where(
                note_tags.c.user_id == user_id,
                note_tags.c.note_id == note_id,
            )
        )
        for tag_id in dict.fromkeys(tag_ids):
            self._session.execute(
                insert(note_tags).values(
                    user_id=user_id,
                    note_id=note_id,
                    tag_id=tag_id,
                )
            )

    def list_for_note(self, user_id: UserId, note_id: UUID) -> tuple[str, ...]:
        rows = self._session.execute(
            select(tags.c.name)
            .join(note_tags, note_tags.c.tag_id == tags.c.tag_id)
            .where(
                note_tags.c.user_id == user_id,
                note_tags.c.note_id == note_id,
                tags.c.user_id == user_id,
            )
            .order_by(tags.c.name)
        ).scalars()
        return tuple(rows)

    def list_for_user(self, user_id: UserId) -> Sequence[TagSummary]:
        rows = self._session.execute(
            select(tags.c.name, func.count(note_tags.c.note_id))
            .select_from(
                tags.join(
                    note_tags,
                    and_(
                        note_tags.c.tag_id == tags.c.tag_id,
                        note_tags.c.user_id == user_id,
                    ),
                ).join(
                    notes,
                    and_(
                        notes.c.note_id == note_tags.c.note_id,
                        notes.c.user_id == user_id,
                    ),
                )
            )
            .where(tags.c.user_id == user_id, notes.c.deleted_at.is_(None))
            .group_by(tags.c.name)
            .order_by(tags.c.name)
        ).all()
        return tuple(TagSummary(name=name, note_count=int(count)) for name, count in rows)


class SqlCardDefinitionRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def _select(self) -> Any:
        return (
            select(card_definitions, card_templates.c.key)
            .join(
                card_templates,
                card_templates.c.template_id == card_definitions.c.template_id,
            )
        )

    def list_active_for_note(
        self,
        user_id: UserId,
        note_id: UUID,
    ) -> Sequence[CardDefinition]:
        rows = self._session.execute(
            self._select()
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.note_id == note_id,
                card_definitions.c.deleted_at.is_(None),
            )
            .order_by(card_definitions.c.ordinal, card_definitions.c.template_id)
        ).mappings()
        return tuple(
            card_definition_from_row(row, str(row["key"])) for row in rows
        )

    def list_active_for_card_ids(
        self,
        user_id: UserId,
        card_ids: Collection[CardId],
    ) -> Sequence[CardDefinition]:
        wanted = list(card_ids)
        if not wanted:
            return ()
        rows = self._session.execute(
            self._select()
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.fsrs_card_id.in_(wanted),
                card_definitions.c.deleted_at.is_(None),
            )
            .order_by(card_definitions.c.ordinal, card_definitions.c.template_id)
        ).mappings()
        return tuple(
            card_definition_from_row(row, str(row["key"])) for row in rows
        )

    def list_scope_card_ids(
        self,
        user_id: UserId,
        *,
        deck_ids: Collection[UUID] | None,
        tag: str | None,
        card_ids: Collection[CardId] | None,
        snapshot_members: Collection[CardId] | None,
    ) -> Sequence[CardId]:
        statement = (
            select(card_definitions.c.fsrs_card_id)
            .join(
                notes,
                and_(
                    notes.c.user_id == card_definitions.c.user_id,
                    notes.c.note_id == card_definitions.c.note_id,
                ),
            )
            .join(
                decks,
                and_(
                    decks.c.user_id == notes.c.user_id,
                    decks.c.deck_id == notes.c.deck_id,
                ),
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.deleted_at.is_(None),
                notes.c.deleted_at.is_(None),
                decks.c.deleted_at.is_(None),
            )
            .distinct()
        )
        if deck_ids is not None:
            statement = statement.where(notes.c.deck_id.in_(list(deck_ids)))
        if tag is not None:
            statement = (
                statement.join(
                    note_tags,
                    and_(
                        note_tags.c.user_id == card_definitions.c.user_id,
                        note_tags.c.note_id == card_definitions.c.note_id,
                    ),
                )
                .join(
                    tags,
                    and_(
                        tags.c.user_id == note_tags.c.user_id,
                        tags.c.tag_id == note_tags.c.tag_id,
                    ),
                )
                .where(tags.c.name == tag)
            )
        if card_ids is not None:
            statement = statement.where(
                card_definitions.c.fsrs_card_id.in_([CardId(value) for value in card_ids])
            )
        if snapshot_members is not None:
            statement = statement.where(
                card_definitions.c.fsrs_card_id.in_(
                    [CardId(value) for value in snapshot_members]
                )
            )
        rows = self._session.execute(statement).scalars()
        return tuple(CardId(row) for row in rows)

    def card_deck_map(
        self,
        user_id: UserId,
        card_ids: Collection[CardId],
    ) -> dict[CardId, UUID]:
        wanted = list(card_ids)
        if not wanted:
            return {}
        rows = self._session.execute(
            select(card_definitions.c.fsrs_card_id, notes.c.deck_id)
            .join(
                notes,
                and_(
                    notes.c.user_id == card_definitions.c.user_id,
                    notes.c.note_id == card_definitions.c.note_id,
                ),
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.fsrs_card_id.in_(wanted),
                card_definitions.c.deleted_at.is_(None),
                notes.c.deleted_at.is_(None),
            )
        ).all()
        return {CardId(card_id): deck_id for card_id, deck_id in rows}

    def deck_state_counts(
        self,
        user_id: UserId,
        *,
        now_utc: datetime,
    ) -> Sequence[tuple[UUID, int, int, int, int, int, int]]:
        new_state = State.NEW.value
        learning_states = (State.LEARNING.value, State.RELEARNING.value)
        review_state = State.REVIEW.value
        mature_threshold_days = 21.0
        rows = self._session.execute(
            select(
                notes.c.deck_id,
                func.sum(
                    case((cards.c.state == new_state, 1), else_=0)
                ).label("new_count"),
                func.sum(
                    case((cards.c.state.in_(learning_states), 1), else_=0)
                ).label("learn_count"),
                func.sum(
                    case(
                        (
                            and_(
                                cards.c.state == review_state,
                                cards.c.due <= now_utc,
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("due_count"),
                func.count().label("total_count"),
                func.sum(
                    case(
                        (
                            and_(
                                cards.c.state == review_state,
                                cards.c.stability >= mature_threshold_days,
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("mature_count"),
                func.sum(
                    case(
                        (
                            and_(
                                cards.c.state == review_state,
                                cards.c.stability < mature_threshold_days,
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("young_count"),
            )
            .select_from(
                card_definitions.join(
                    notes,
                    and_(
                        notes.c.user_id == card_definitions.c.user_id,
                        notes.c.note_id == card_definitions.c.note_id,
                    ),
                ).join(
                    cards,
                    and_(
                        cards.c.user_id == card_definitions.c.user_id,
                        cards.c.card_id == card_definitions.c.fsrs_card_id,
                    ),
                )
            )
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.deleted_at.is_(None),
                notes.c.deleted_at.is_(None),
            )
            .group_by(notes.c.deck_id)
        ).all()
        return tuple(
            (
                deck_id,
                int(new_count),
                int(learn_count),
                int(due_count),
                int(total_count),
                int(mature_count),
                int(young_count),
            )
            for (
                deck_id,
                new_count,
                learn_count,
                due_count,
                total_count,
                mature_count,
                young_count,
            ) in rows
        )

    def get(self, user_id: UserId, definition_id: UUID) -> CardDefinition | None:
        row = self._session.execute(
            self._select().where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.card_definition_id == definition_id,
            )
        ).mappings().first()
        return card_definition_from_row(row, str(row["key"])) if row is not None else None

    def find_active_by_fsrs_card(
        self,
        user_id: UserId,
        card_id: CardId,
    ) -> CardDefinition | None:
        row = self._session.execute(
            self._select().where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.fsrs_card_id == card_id,
                card_definitions.c.deleted_at.is_(None),
            )
        ).mappings().first()
        return card_definition_from_row(row, str(row["key"])) if row is not None else None

    def add(self, user_id: UserId, definition: CardDefinition) -> None:
        if definition.user_id != user_id:
            raise InvalidNote("card definition does not belong to this user")
        try:
            self._session.execute(
                insert(card_definitions).values(
                    **card_definition_to_values(definition)
                )
            )
        except IntegrityError as exc:
            _raise_storage_error(exc)

    def save(self, user_id: UserId, definition: CardDefinition) -> None:
        if definition.user_id != user_id:
            raise InvalidNote("card definition does not belong to this user")
        self._session.execute(
            update(card_definitions)
            .where(
                card_definitions.c.user_id == user_id,
                card_definitions.c.card_definition_id == definition.id,
            )
            .values(**card_definition_to_values(definition))
        )


class SqlPriorityRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get(self, user_id: UserId, card_id: CardId) -> int:
        value = self._session.execute(
            select(card_priorities.c.priority).where(
                card_priorities.c.user_id == user_id,
                card_priorities.c.card_id == card_id,
            )
        ).scalar_one_or_none()
        return PRIORITY_DEFAULT if value is None else int(value)

    def set(
        self,
        user_id: UserId,
        card_id: CardId,
        priority: int,
        *,
        now: datetime,
    ) -> None:
        if not 1 <= priority <= 5:
            raise InvalidPriority(priority)
        existing = self._session.execute(
            select(card_priorities.c.card_id).where(
                card_priorities.c.user_id == user_id,
                card_priorities.c.card_id == card_id,
            )
        ).scalar_one_or_none()
        if existing is None:
            self._session.execute(
                insert(card_priorities).values(
                    user_id=user_id,
                    card_id=card_id,
                    priority=priority,
                    created_at=now,
                    updated_at=now,
                )
            )
        else:
            self._session.execute(
                update(card_priorities)
                .where(
                    card_priorities.c.user_id == user_id,
                    card_priorities.c.card_id == card_id,
                )
                .values(priority=priority, updated_at=now)
            )

    def labels(self, user_id: UserId) -> Sequence[PriorityLabel]:
        rows = self._session.execute(
            select(priority_labels)
            .where(priority_labels.c.user_id == user_id)
            .order_by(priority_labels.c.priority)
        ).mappings()
        return tuple(priority_label_from_row(row) for row in rows)

    def save_labels(
        self,
        user_id: UserId,
        labels: Sequence[PriorityLabel],
        *,
        now: datetime,
    ) -> None:
        for label in labels:
            existing = self._session.execute(
                select(priority_labels.c.priority).where(
                    priority_labels.c.user_id == user_id,
                    priority_labels.c.priority == label.priority,
                )
            ).scalar_one_or_none()
            if existing is None:
                self._session.execute(
                    insert(priority_labels).values(
                        user_id=user_id,
                        priority=label.priority,
                        label=label.label,
                        updated_at=now,
                    )
                )
            else:
                self._session.execute(
                    update(priority_labels)
                    .where(
                        priority_labels.c.user_id == user_id,
                        priority_labels.c.priority == label.priority,
                    )
                    .values(label=label.label, updated_at=now)
                )


class SqlGroupRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def _members(self, user_id: UserId, group_id: UUID) -> tuple[CardId, ...]:
        rows = self._session.execute(
            select(group_members.c.card_id)
            .where(
                group_members.c.user_id == user_id,
                group_members.c.group_id == group_id,
            )
            .order_by(group_members.c.card_id)
        ).scalars()
        return tuple(CardId(row) for row in rows)

    def get(self, user_id: UserId, group_id: UUID) -> Group | None:
        row = self._session.execute(
            select(groups).where(
                groups.c.user_id == user_id,
                groups.c.group_id == group_id,
                groups.c.deleted_at.is_(None),
            )
        ).mappings().first()
        if row is None:
            return None
        return group_from_row(row, self._members(user_id, group_id))

    def list_for_user(self, user_id: UserId) -> Sequence[Group]:
        rows = self._session.execute(
            select(groups)
            .where(groups.c.user_id == user_id, groups.c.deleted_at.is_(None))
            .order_by(groups.c.created_at, groups.c.group_id)
        ).mappings()
        return tuple(group_from_row(row) for row in rows)

    def add(self, user_id: UserId, group: Group) -> None:
        if group.user_id != user_id:
            raise ContentError("group does not belong to this user")
        try:
            self._session.execute(insert(groups).values(**group_to_values(group)))
        except IntegrityError as exc:
            _raise_storage_error(exc)

    def save(self, user_id: UserId, group: Group) -> None:
        if group.user_id != user_id:
            raise ContentError("group does not belong to this user")
        self._session.execute(
            update(groups)
            .where(groups.c.user_id == user_id, groups.c.group_id == group.id)
            .values(**group_to_values(group))
        )

    def set_members(
        self,
        user_id: UserId,
        group_id: UUID,
        card_ids: Sequence[CardId],
    ) -> None:
        self._session.execute(
            delete(group_members).where(
                group_members.c.user_id == user_id,
                group_members.c.group_id == group_id,
            )
        )
        for card_id in dict.fromkeys(card_ids):
            self._session.execute(
                insert(group_members).values(
                    user_id=user_id,
                    group_id=group_id,
                    card_id=card_id,
                )
            )


class SqlWeightProfileRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def _weights(self, user_id: UserId, profile_id: UUID) -> dict[UUID, int]:
        rows = self._session.execute(
            select(
                weight_profile_decks.c.deck_id,
                weight_profile_decks.c.weight_tenths,
            ).where(
                weight_profile_decks.c.user_id == user_id,
                weight_profile_decks.c.profile_id == profile_id,
            )
        ).all()
        return {deck_id: int(weight) for deck_id, weight in rows}

    def get(self, user_id: UserId, profile_id: UUID) -> WeightProfile | None:
        row = self._session.execute(
            select(weight_profiles).where(
                weight_profiles.c.user_id == user_id,
                weight_profiles.c.profile_id == profile_id,
            )
        ).mappings().first()
        if row is None:
            return None
        return weight_profile_from_row(row, self._weights(user_id, profile_id))

    def list_for_user(self, user_id: UserId) -> Sequence[WeightProfile]:
        rows = self._session.execute(
            select(weight_profiles)
            .where(weight_profiles.c.user_id == user_id)
            .order_by(weight_profiles.c.name)
        ).mappings()
        return tuple(
            weight_profile_from_row(row, self._weights(user_id, row["profile_id"]))
            for row in rows
        )

    def add(self, user_id: UserId, profile: WeightProfile) -> None:
        if profile.user_id != user_id:
            raise ContentError("weight profile does not belong to this user")
        try:
            self._session.execute(
                insert(weight_profiles).values(**weight_profile_to_values(profile))
            )
        except IntegrityError as exc:
            columns = unique_conflict_columns(exc)
            if columns:
                raise DuplicateName("weight profile", profile.name) from exc
            _raise_storage_error(exc)
        self._replace_weights(user_id, profile)

    def save(self, user_id: UserId, profile: WeightProfile) -> None:
        if profile.user_id != user_id:
            raise ContentError("weight profile does not belong to this user")
        self._session.execute(
            update(weight_profiles)
            .where(
                weight_profiles.c.user_id == user_id,
                weight_profiles.c.profile_id == profile.id,
            )
            .values(**weight_profile_to_values(profile))
        )
        self._replace_weights(user_id, profile)

    def _replace_weights(self, user_id: UserId, profile: WeightProfile) -> None:
        self._session.execute(
            delete(weight_profile_decks).where(
                weight_profile_decks.c.user_id == user_id,
                weight_profile_decks.c.profile_id == profile.id,
            )
        )
        for deck_id, weight in profile.weights.items():
            self._session.execute(
                insert(weight_profile_decks).values(
                    user_id=user_id,
                    profile_id=profile.id,
                    deck_id=deck_id,
                    weight_tenths=weight,
                )
            )

    def delete(self, user_id: UserId, profile_id: UUID) -> None:
        self._session.execute(
            delete(weight_profile_decks).where(
                weight_profile_decks.c.user_id == user_id,
                weight_profile_decks.c.profile_id == profile_id,
            )
        )
        self._session.execute(
            delete(weight_profiles).where(
                weight_profiles.c.user_id == user_id,
                weight_profiles.c.profile_id == profile_id,
            )
        )


class SqlPresetOptimizationRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    @staticmethod
    def _from_row(row: Any) -> PresetOptimization:
        return PresetOptimization(
            id=row["optimization_id"],
            user_id=row["user_id"],
            preset_id=row["preset_id"],
            preset_version_before=int(row["preset_version_before"]),
            preset_version_after=int(row["preset_version_after"]),
            review_count=int(row["review_count"]),
            card_count=int(row["card_count"]),
            duration_ms=int(row["duration_ms"]),
            parameters=tuple(float(value) for value in row["parameters"]),
            previous_parameters=tuple(
                float(value) for value in row["previous_parameters"]
            ),
            created_at=row["created_at"],
        )

    def latest(
        self,
        user_id: UserId,
        preset_id: UUID,
    ) -> PresetOptimization | None:
        row = self._session.execute(
            select(preset_optimizations)
            .where(
                preset_optimizations.c.user_id == user_id,
                preset_optimizations.c.preset_id == preset_id,
            )
            .order_by(
                preset_optimizations.c.created_at.desc(),
                preset_optimizations.c.optimization_id.desc(),
            )
            .limit(1)
        ).mappings().first()
        return self._from_row(row) if row is not None else None

    def latest_for_user(self, user_id: UserId) -> Sequence[PresetOptimization]:
        rows = self._session.execute(
            select(preset_optimizations)
            .where(preset_optimizations.c.user_id == user_id)
            .order_by(
                preset_optimizations.c.created_at.desc(),
                preset_optimizations.c.optimization_id.desc(),
            )
        ).mappings()
        latest: dict[UUID, PresetOptimization] = {}
        for row in rows:
            value = self._from_row(row)
            latest.setdefault(value.preset_id, value)
        return tuple(latest.values())

    def review_stats(self, user_id: UserId, preset_id: UUID) -> tuple[int, int]:
        reviews, cards_seen = self._session.execute(
            select(
                func.count(),
                func.count(func.distinct(review_logs.c.card_id)),
            ).where(
                review_logs.c.user_id == user_id,
                review_logs.c.preset_id == preset_id,
            )
        ).one()
        return int(reviews), int(cards_seen)

    def add(self, user_id: UserId, optimization: PresetOptimization) -> None:
        if optimization.user_id != user_id:
            raise ContentError("optimization does not belong to this user")
        self._session.execute(
            insert(preset_optimizations).values(
                optimization_id=optimization.id,
                user_id=user_id,
                preset_id=optimization.preset_id,
                preset_version_before=optimization.preset_version_before,
                preset_version_after=optimization.preset_version_after,
                review_count=optimization.review_count,
                card_count=optimization.card_count,
                duration_ms=optimization.duration_ms,
                parameters=list(optimization.parameters),
                previous_parameters=list(optimization.previous_parameters),
                created_at=optimization.created_at,
            )
        )


class SqlPresetOptionsRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get(self, user_id: UserId, preset_id: UUID) -> PresetOptions | None:
        row = self._session.execute(
            select(preset_options).where(
                preset_options.c.user_id == user_id,
                preset_options.c.preset_id == preset_id,
            )
        ).mappings().first()
        if row is None:
            return None
        return PresetOptions(
            user_id=row["user_id"],
            preset_id=row["preset_id"],
            version=int(row["version"]),
            leech_threshold=int(row["leech_threshold"]),
            leech_action=row["leech_action"],
            max_answer_seconds=int(row["max_answer_seconds"]),
            show_timer=bool(row["show_timer"]),
            stop_timer_on_answer=bool(row["stop_timer_on_answer"]),
            auto_advance_question_seconds=float(row["auto_advance_question_seconds"]),
            auto_advance_answer_seconds=float(row["auto_advance_answer_seconds"]),
            auto_advance_question_action=row["auto_advance_question_action"],
            auto_advance_answer_action=row["auto_advance_answer_action"],
            new_gather_order=row["new_gather_order"],
            new_sort_order=row["new_sort_order"],
            new_review_order=row["new_review_order"],
            interday_order=row["interday_order"],
            review_sort_order=row["review_sort_order"],
            updated_at=row["updated_at"],
        )

    def add(self, user_id: UserId, options: PresetOptions) -> None:
        if options.user_id != user_id:
            raise ContentError("preset options do not belong to this user")
        self._session.execute(
            insert(preset_options).values(_preset_options_values(options))
        )

    def save(
        self,
        user_id: UserId,
        options: PresetOptions,
    ) -> PresetOptions:
        existing = self.get(user_id, options.preset_id)
        if existing is None:
            raise ContentError("preset options are missing")
        if existing.version != options.version:
            raise ContentError("preset options changed concurrently")
        saved = replace(options, version=existing.version + 1)
        self._session.execute(
            update(preset_options)
            .where(
                preset_options.c.user_id == user_id,
                preset_options.c.preset_id == options.preset_id,
                preset_options.c.version == options.version,
            )
            .values(_preset_options_values(saved))
        )
        return saved


def _preset_options_values(options: PresetOptions) -> dict[str, Any]:
    return {
        "user_id": options.user_id,
        "preset_id": options.preset_id,
        "version": options.version,
        "leech_threshold": options.leech_threshold,
        "leech_action": options.leech_action,
        "max_answer_seconds": options.max_answer_seconds,
        "show_timer": options.show_timer,
        "stop_timer_on_answer": options.stop_timer_on_answer,
        "auto_advance_question_seconds": options.auto_advance_question_seconds,
        "auto_advance_answer_seconds": options.auto_advance_answer_seconds,
        "auto_advance_question_action": options.auto_advance_question_action,
        "auto_advance_answer_action": options.auto_advance_answer_action,
        "new_gather_order": options.new_gather_order,
        "new_sort_order": options.new_sort_order,
        "new_review_order": options.new_review_order,
        "interday_order": options.interday_order,
        "review_sort_order": options.review_sort_order,
        "updated_at": options.updated_at,
    }


class SqlCardSuspensionRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def is_suspended(self, user_id: UserId, card_id: UUID) -> bool:
        return (
            self._session.execute(
                select(card_suspensions.c.card_id).where(
                    card_suspensions.c.user_id == user_id,
                    card_suspensions.c.card_id == card_id,
                )
            ).scalar_one_or_none()
            is not None
        )

    def suspended_ids(
        self,
        user_id: UserId,
        card_ids: Collection[UUID],
    ) -> set[UUID]:
        if not card_ids:
            return set()
        rows = self._session.execute(
            select(card_suspensions.c.card_id).where(
                card_suspensions.c.user_id == user_id,
                card_suspensions.c.card_id.in_(list(card_ids)),
            )
        ).scalars()
        return {row for row in rows}

    def suspend(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        reason: str,
        now: datetime,
        note: str | None = None,
    ) -> None:
        existing = self.is_suspended(user_id, card_id)
        if existing:
            return
        self._session.execute(
            insert(card_suspensions).values(
                user_id=user_id,
                card_id=card_id,
                suspended_at=now,
                reason=reason,
                note=note,
            )
        )

    def unsuspend(self, user_id: UserId, card_id: UUID) -> None:
        self._session.execute(
            delete(card_suspensions).where(
                card_suspensions.c.user_id == user_id,
                card_suspensions.c.card_id == card_id,
            )
        )


class SqlCardFlagRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def get(self, user_id: UserId, card_id: UUID) -> int:
        value = self._session.execute(
            select(card_flags.c.flag).where(
                card_flags.c.user_id == user_id,
                card_flags.c.card_id == card_id,
            )
        ).scalar_one_or_none()
        return int(value) if value is not None else 0

    def set(
        self,
        user_id: UserId,
        card_id: UUID,
        flag: int,
        *,
        now: datetime,
    ) -> None:
        if not 0 <= flag <= 7:
            raise ValueError("flag must be between 0 and 7")
        self._session.execute(
            delete(card_flags).where(
                card_flags.c.user_id == user_id,
                card_flags.c.card_id == card_id,
            )
        )
        if flag == 0:
            return
        self._session.execute(
            insert(card_flags).values(
                user_id=user_id,
                card_id=card_id,
                flag=flag,
                updated_at=now,
            )
        )


class SqlCardBurialRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def buried_ids(
        self,
        user_id: UserId,
        card_ids: Collection[UUID],
        *,
        on_day: str,
    ) -> set[UUID]:
        if not card_ids:
            return set()
        rows = self._session.execute(
            select(card_burials.c.card_id).where(
                card_burials.c.user_id == user_id,
                card_burials.c.card_id.in_(list(card_ids)),
                card_burials.c.until_day > on_day,
            )
        ).scalars()
        return {row for row in rows}

    def until_day(self, user_id: UserId, card_id: UUID, *, on_day: str) -> str | None:
        value = self._session.execute(
            select(card_burials.c.until_day).where(
                card_burials.c.user_id == user_id,
                card_burials.c.card_id == card_id,
                card_burials.c.until_day > on_day,
            )
        ).scalar_one_or_none()
        return str(value) if value is not None else None

    def bury(
        self,
        user_id: UserId,
        card_id: UUID,
        *,
        now: datetime,
        until_day: str,
    ) -> None:
        self.unbury(user_id, card_id)
        self._session.execute(
            insert(card_burials).values(
                user_id=user_id,
                card_id=card_id,
                buried_at=now,
                until_day=until_day,
            )
        )

    def unbury(self, user_id: UserId, card_id: UUID) -> None:
        self._session.execute(
            delete(card_burials).where(
                card_burials.c.user_id == user_id,
                card_burials.c.card_id == card_id,
            )
        )


class SqlRetentionOptionRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def list_for_user(self, user_id: UserId) -> tuple[float, ...]:
        rows = self._session.execute(
            select(retention_options.c.retention)
            .where(retention_options.c.user_id == user_id)
            .order_by(retention_options.c.position)
        ).scalars()
        return tuple(float(row) for row in rows)

    def replace_for_user(self, user_id: UserId, values: Sequence[float]) -> None:
        if not 1 <= len(values) <= 5:
            raise ValueError("one to five retention choices are required")
        self._session.execute(
            delete(retention_options).where(
                retention_options.c.user_id == user_id,
            )
        )
        for position, value in enumerate(values, start=1):
            self._session.execute(
                insert(retention_options).values(
                    user_id=user_id,
                    position=position,
                    retention=value,
                )
            )
