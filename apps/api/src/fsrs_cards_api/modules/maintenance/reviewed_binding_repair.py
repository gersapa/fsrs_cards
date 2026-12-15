"""Restore scheduling for reviewed bindings a legacy conversion reset.

The 2026-11-29 bulk note-type conversion ran the old semantics: every active
binding was soft-deleted and a fresh card was created for each target card
type. ``cards`` has no ``deleted_at`` column, so the old card rows still carry
their due date, FSRS state, and review logs; only their bindings are detached.

This module finds those pairs, parks the fresh binding, and reactivates the
reviewed old binding in place, copying the target template from the binding it
replaces. It never writes card rows, never touches review logs, and is
idempotent. See ADR 0219.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any
from uuid import UUID

from fsrs_core.domain.card import Card
from fsrs_core.kernel.ids import CardId, UserId
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.models import (
    card_burials,
    card_definitions,
    card_flags,
    card_importance,
    card_schedule_changes,
    card_skips,
    card_suspensions,
    notes,
)
from fsrs_cards_api.infrastructure.content.repositories import (
    SqlCardDefinitionRepository,
)
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWork,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards
from fsrs_cards_api.infrastructure.fsrs_adapter.repositories import (
    SqlCardRepository,
    SqlReviewLogRepository,
)
from fsrs_cards_api.modules.content.deletion import SYSTEM
from fsrs_cards_api.modules.content.models import CardDefinition


class RepairVerificationError(RuntimeError):
    """The repair wrote a shape other than the one it planned."""


@dataclass(frozen=True, slots=True)
class CardState:
    """The FSRS fields a repair must leave byte-identical."""

    state: int
    step: int | None
    stability: float | None
    difficulty: float | None
    due: datetime
    last_review: datetime | None
    reps: int
    lapses: int
    retention_override: float | None
    version: int

    @classmethod
    def from_card(cls, card: Card) -> CardState:
        return cls(
            state=int(card.state),
            step=card.step,
            stability=card.stability,
            difficulty=card.difficulty,
            due=card.due,
            last_review=card.last_review,
            reps=card.reps,
            lapses=card.lapses,
            retention_override=card.retention_override,
            version=card.version,
        )


@dataclass(frozen=True, slots=True)
class RepairPair:
    """A reviewed soft-deleted binding and the fresh one holding its key."""

    old: CardDefinition
    fresh: CardDefinition
    template_name: str
    card: CardState
    review_count: int
    side_rows: tuple[str, ...] = ()

    @property
    def user_id(self) -> UserId:
        return self.old.user_id

    @property
    def note_id(self) -> UUID:
        return self.old.note_id


@dataclass(frozen=True, slots=True)
class RepairSkip:
    note_id: UUID
    definition_id: UUID
    reason: str


@dataclass(slots=True)
class RepairReport:
    pairs: list[RepairPair] = field(default_factory=list)
    skipped: list[RepairSkip] = field(default_factory=list)
    ignored_unreviewed: int = 0
    notes_considered: int = 0

    @property
    def review_total(self) -> int:
        return sum(pair.review_count for pair in self.pairs)

    def merge(self, other: RepairReport) -> None:
        self.pairs.extend(other.pairs)
        self.skipped.extend(other.skipped)
        self.ignored_unreviewed += other.ignored_unreviewed
        self.notes_considered += other.notes_considered


@dataclass(frozen=True, slots=True)
class ApplyResult:
    applied: list[RepairPair]
    skipped: list[RepairSkip]


def discover(
    session: Session,
    *,
    user_id: UserId,
    note_id: UUID | None = None,
    allow_fresh_side_rows: bool = False,
) -> RepairReport:
    """Find reviewed, system-deleted bindings and their fresh competitors.

    Read-only: every statement is a ``SELECT``.
    """
    definition_repo = SqlCardDefinitionRepository(session)
    card_repo = SqlCardRepository(session)
    log_repo = SqlReviewLogRepository(session)

    report = RepairReport()
    candidate_statement = (
        select(
            card_definitions.c.card_definition_id,
            card_definitions.c.note_id,
        )
        .select_from(
            card_definitions.join(
                cards,
                and_(
                    cards.c.user_id == card_definitions.c.user_id,
                    cards.c.card_id == card_definitions.c.fsrs_card_id,
                ),
            ).join(
                notes,
                and_(
                    notes.c.user_id == card_definitions.c.user_id,
                    notes.c.note_id == card_definitions.c.note_id,
                ),
            )
        )
        .where(
            card_definitions.c.user_id == user_id,
            card_definitions.c.deleted_at.is_not(None),
            card_definitions.c.deleted_reason == SYSTEM,
            cards.c.reps > 0,
            notes.c.deleted_at.is_(None),
        )
    )
    if note_id is not None:
        candidate_statement = candidate_statement.where(
            card_definitions.c.note_id == note_id
        )
    by_note: dict[UUID, set[UUID]] = defaultdict(set)
    for definition_id, candidate_note_id in session.execute(
        candidate_statement
    ).all():
        by_note[candidate_note_id].add(definition_id)

    report.ignored_unreviewed = _unreviewed_deleted_bindings(
        session, user_id=user_id, note_id=note_id
    )
    report.notes_considered = len(by_note)

    for note_uuid in sorted(by_note, key=str):
        definitions = list(
            definition_repo.list_for_note(
                user_id, note_uuid, include_deleted=True
            )
        )
        definitions_by_id = {
            definition.id: definition for definition in definitions
        }
        names = definition_repo.template_names_for_note(user_id, note_uuid)
        card_map = {
            card.id: card
            for card in card_repo.get_many(
                user_id,
                [definition.fsrs_card_id for definition in definitions],
            )
        }
        actives = [
            definition
            for definition in definitions
            if definition.deleted_at is None
        ]
        olds = sorted(
            (
                definitions_by_id[definition_id]
                for definition_id in by_note[note_uuid]
                if definition_id in definitions_by_id
            ),
            key=lambda definition: (definition.ordinal, str(definition.id)),
        )
        used_fresh: set[UUID] = set()
        for old in olds:
            pair, skip_reason = _pair_for(
                old,
                actives=actives,
                names=names,
                card_map=card_map,
                log_repo=log_repo,
                session=session,
                user_id=user_id,
                used_fresh=used_fresh,
                allow_fresh_side_rows=allow_fresh_side_rows,
            )
            if pair is not None:
                report.pairs.append(pair)
                used_fresh.add(pair.fresh.id)
            else:
                report.skipped.append(
                    RepairSkip(
                        note_id=note_uuid,
                        definition_id=old.id,
                        reason=skip_reason or "unknown",
                    )
                )
    return report


def _pair_for(
    old: CardDefinition,
    *,
    actives: Sequence[CardDefinition],
    names: Mapping[UUID, str],
    card_map: dict[CardId, Card],
    log_repo: SqlReviewLogRepository,
    session: Session,
    user_id: UserId,
    used_fresh: set[UUID],
    allow_fresh_side_rows: bool,
) -> tuple[RepairPair | None, str | None]:
    name = names.get(old.template_id)
    if name is None:
        return None, "unknown_template"
    old_card = card_map.get(old.fsrs_card_id)
    if old_card is None:
        return None, "missing_card"

    matches = [
        definition
        for definition in actives
        if definition.template_key == old.template_key
        and definition.ordinal == old.ordinal
    ]
    if not matches:
        folded = name.casefold()
        matches = [
            definition
            for definition in actives
            if definition.ordinal == old.ordinal
            and names.get(definition.template_id, "").casefold() == folded
        ]
    if not matches:
        return None, "no_competitor"
    if len(matches) > 1:
        return None, "multiple_active"
    fresh = matches[0]
    if fresh.id in used_fresh:
        return None, "duplicate_competitor"

    fresh_card = card_map.get(fresh.fsrs_card_id)
    if fresh_card is None:
        return None, "missing_competitor_card"
    if fresh_card.reps > 0 or log_repo.list_for_card(
        user_id, fresh.fsrs_card_id, limit=1
    ):
        return None, "fresh_has_history"

    side_rows = _side_rows(session, user_id, fresh.fsrs_card_id)
    if side_rows and not allow_fresh_side_rows:
        return None, "fresh_side_rows"

    review_count = len(log_repo.list_for_card(user_id, old.fsrs_card_id))
    return (
        RepairPair(
            old=old,
            fresh=fresh,
            template_name=name,
            card=CardState.from_card(old_card),
            review_count=review_count,
            side_rows=side_rows,
        ),
        None,
    )


def _unreviewed_deleted_bindings(
    session: Session,
    *,
    user_id: UserId,
    note_id: UUID | None,
) -> int:
    statement = (
        select(func.count())
        .select_from(
            card_definitions.join(
                cards,
                and_(
                    cards.c.user_id == card_definitions.c.user_id,
                    cards.c.card_id == card_definitions.c.fsrs_card_id,
                ),
            ).join(
                notes,
                and_(
                    notes.c.user_id == card_definitions.c.user_id,
                    notes.c.note_id == card_definitions.c.note_id,
                ),
            )
        )
        .where(
            card_definitions.c.user_id == user_id,
            card_definitions.c.deleted_at.is_not(None),
            card_definitions.c.deleted_reason == SYSTEM,
            cards.c.reps == 0,
            notes.c.deleted_at.is_(None),
        )
    )
    if note_id is not None:
        statement = statement.where(card_definitions.c.note_id == note_id)
    return int(session.execute(statement).scalar_one())


def _side_rows(
    session: Session,
    user_id: UserId,
    card_id: CardId,
) -> tuple[str, ...]:
    found: list[str] = []
    tables = (
        (card_suspensions, "suspension"),
        (card_flags, "flag"),
        (card_burials, "burial"),
        (card_skips, "skip"),
        (card_importance, "importance"),
        (card_schedule_changes, "schedule_change"),
    )
    for table, label in tables:
        row = session.execute(
            select(1)
            .select_from(table)
            .where(
                table.c.user_id == user_id,
                table.c.card_id == card_id,
            )
            .limit(1)
        ).first()
        if row is not None:
            found.append(label)
    return tuple(found)


def apply(
    uow: SqlContentUnitOfWork,
    pairs: Sequence[RepairPair],
    *,
    now: datetime,
) -> ApplyResult:
    """Park each fresh binding, then reactivate its reviewed predecessor.

    The two phases stay in one transaction and in this order: the partial
    unique index allows a single active binding per note/template/ordinal.
    """
    applied: list[RepairPair] = []
    skipped: list[RepairSkip] = []
    for pair in pairs:
        definitions = {
            definition.id: definition
            for definition in uow.card_definitions.list_for_note(
                pair.user_id, pair.note_id, include_deleted=True
            )
        }
        old = definitions.get(pair.old.id)
        fresh = definitions.get(pair.fresh.id)
        if (
            old is None
            or old.deleted_at is None
            or fresh is None
            or fresh.deleted_at is not None
        ):
            skipped.append(
                RepairSkip(pair.note_id, pair.old.id, "stale_pair")
            )
            continue
        names = uow.card_definitions.template_names_for_note(
            pair.user_id, pair.note_id
        )
        if fresh.ordinal != old.ordinal or names.get(
            fresh.template_id, ""
        ).casefold() != names.get(old.template_id, "").casefold():
            skipped.append(
                RepairSkip(pair.note_id, pair.old.id, "stale_match")
            )
            continue
        applied.append(replace(pair, old=old, fresh=fresh))

    by_user: dict[UserId, list[RepairPair]] = defaultdict(list)
    for pair in applied:
        by_user[pair.user_id].append(pair)
    for user_uuid, user_pairs in by_user.items():
        parked = [
            replace(
                pair.fresh,
                deleted_at=now,
                deleted_reason=SYSTEM,
                deletion_batch_id=pair.old.deletion_batch_id,
                updated_at=now,
            )
            for pair in user_pairs
        ]
        uow.card_definitions.save_many(user_uuid, parked)
        reactivated = [
            replace(
                pair.old,
                template_id=pair.fresh.template_id,
                template_key=pair.fresh.template_key,
                ordinal=pair.fresh.ordinal,
                deleted_at=None,
                deleted_reason=None,
                deletion_batch_id=None,
                updated_at=now,
            )
            for pair in user_pairs
        ]
        uow.card_definitions.save_many(user_uuid, reactivated)
    return ApplyResult(applied=applied, skipped=skipped)


def verify(
    uow: SqlContentUnitOfWork,
    pairs: Sequence[RepairPair],
) -> None:
    """Assert the repaired shape and that no card or log moved."""
    for pair in pairs:
        definitions = {
            definition.id: definition
            for definition in uow.card_definitions.list_for_note(
                pair.user_id, pair.note_id, include_deleted=True
            )
        }
        old = definitions.get(pair.old.id)
        fresh = definitions.get(pair.fresh.id)
        if old is None or old.deleted_at is not None:
            raise RepairVerificationError(
                f"binding {pair.old.id} is not active after the repair"
            )
        if old.fsrs_card_id != pair.old.fsrs_card_id:
            raise RepairVerificationError(
                f"binding {pair.old.id} changed card id"
            )
        if fresh is None or fresh.deleted_at is None:
            raise RepairVerificationError(
                f"binding {pair.fresh.id} is still active after the repair"
            )
        card = uow.cards.get(pair.user_id, pair.old.fsrs_card_id)
        if card is None or CardState.from_card(card) != pair.card:
            raise RepairVerificationError(
                f"card {pair.old.fsrs_card_id} changed scheduling state"
            )
        review_count = len(
            uow.review_logs.list_for_card(pair.user_id, pair.old.fsrs_card_id)
        )
        if review_count != pair.review_count:
            raise RepairVerificationError(
                f"card {pair.old.fsrs_card_id} changed its review count"
            )


def report_to_dict(report: RepairReport) -> dict[str, Any]:
    return {
        "pairs": [
            {
                "note_id": str(pair.note_id),
                "template_name": pair.template_name,
                "old_definition_id": str(pair.old.id),
                "fresh_definition_id": str(pair.fresh.id),
                "old_card_id": str(pair.old.fsrs_card_id),
                "fresh_card_id": str(pair.fresh.fsrs_card_id),
                "state": pair.card.state,
                "reps": pair.card.reps,
                "lapses": pair.card.lapses,
                "due": pair.card.due.isoformat(),
                "last_review": (
                    pair.card.last_review.isoformat()
                    if pair.card.last_review is not None
                    else None
                ),
                "review_count": pair.review_count,
                "side_rows": list(pair.side_rows),
            }
            for pair in report.pairs
        ],
        "skipped": [
            {
                "note_id": str(skip.note_id),
                "definition_id": str(skip.definition_id),
                "reason": skip.reason,
            }
            for skip in report.skipped
        ],
        "ignored_unreviewed": report.ignored_unreviewed,
        "notes_considered": report.notes_considered,
        "review_total": report.review_total,
    }
