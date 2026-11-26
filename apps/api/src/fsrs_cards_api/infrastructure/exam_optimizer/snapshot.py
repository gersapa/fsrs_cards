"""Read-only snapshot adapter for ``fsrs_exam_optimizer``.

The library receives neutral DTOs only. This module owns every app-schema query
and never writes: it opens the existing session factory, reads the authoritative
``cards`` state plus the ``browser_cards`` projection, and returns an immutable
``MemorySnapshot``.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime
from hashlib import sha256
from uuid import UUID, uuid4

from fsrs_core.domain.settings import UserSettings
from fsrs_core.kernel.ids import UserId
from fsrs_exam_optimizer import (
    CardMemoryState,
    CardState,
    InvalidMemorySnapshot,
    MemorySnapshot,
    PresetConfig,
    Rating,
)
from sqlalchemy import func, select
from sqlalchemy.engine import RowMapping
from sqlalchemy.orm import Session, sessionmaker

from fsrs_cards_api.infrastructure.content.models import browser_cards, decks
from fsrs_cards_api.infrastructure.fsrs_adapter.models import (
    cards,
    presets,
    review_logs,
    user_settings,
)
from fsrs_cards_api.infrastructure.fsrs_adapter.review_order import (
    review_log_order,
)

from .errors import SnapshotUnavailable


@dataclass(frozen=True, slots=True)
class SnapshotScope:
    """The app's pre-filter for a snapshot.

    Deck subtrees are expanded here before the query so a parent-deck request
    covers its descendants. Tag filters match a tag or one of its
    nested ``parent::child`` descendants, case-insensitively.
    """

    preset_ids: tuple[UUID, ...] = ()
    deck_ids: tuple[UUID, ...] = ()
    card_ids: tuple[UUID, ...] = ()
    tags: tuple[str, ...] = ()
    include_new_cards: bool = True
    exclude_card_ids: tuple[UUID, ...] = ()


def read_user_settings(
    session_factory: sessionmaker[Session],
    user_id: UserId,
) -> UserSettings:
    """Load the user's timezone and study-day settings."""
    with session_factory() as session:
        row = session.execute(
            select(
                user_settings.c.timezone,
                user_settings.c.day_start_hour,
                user_settings.c.default_preset_id,
                user_settings.c.version,
            ).where(user_settings.c.user_id == user_id)
        ).mappings().one_or_none()
    if row is None:
        raise SnapshotUnavailable("user settings are missing")
    return UserSettings(
        user_id=user_id,
        timezone=row["timezone"],
        day_start_hour=row["day_start_hour"],
        default_preset_id=row["default_preset_id"],
        version=row["version"],
    )


def _expand_deck_ids(
    session: Session,
    user_id: UserId,
    deck_ids: Sequence[UUID],
) -> tuple[UUID, ...]:
    rows = session.execute(
        select(decks.c.deck_id, decks.c.parent_deck_id).where(
            decks.c.user_id == user_id
        )
    ).all()
    children: dict[UUID, list[UUID]] = {}
    for deck_id, parent_id in rows:
        if parent_id is not None:
            children.setdefault(parent_id, []).append(deck_id)
    expanded = set(deck_ids)
    stack = list(deck_ids)
    while stack:
        current = stack.pop()
        for child in children.get(current, ()):
            if child not in expanded:
                expanded.add(child)
                stack.append(child)
    return tuple(expanded)


def build_memory_snapshot(
    session_factory: sessionmaker[Session],
    user_id: UserId,
    *,
    now: datetime,
    scope: SnapshotScope | None = None,
    snapshot_id: str | None = None,
) -> MemorySnapshot:
    """Build the neutral snapshot from the app's read-only rows."""
    if now.tzinfo is None:
        raise SnapshotUnavailable("now must be timezone-aware")
    resolved_scope = scope or SnapshotScope()
    settings = read_user_settings(session_factory, user_id)
    today = settings.calendar.study_day(now).value

    with session_factory() as session:
        preset_rows = session.execute(
            select(
                presets.c.preset_id,
                presets.c.parameters,
                presets.c.desired_retention,
                presets.c.learning_steps,
                presets.c.relearning_steps,
                presets.c.maximum_interval,
                presets.c.enable_fuzzing,
                presets.c.version,
            )
            .where(presets.c.user_id == user_id)
            .order_by(presets.c.preset_id)
        ).mappings().all()

        query = (
            select(
                cards.c.card_id,
                cards.c.preset_id,
                cards.c.state,
                cards.c.step,
                cards.c.stability,
                cards.c.difficulty,
                cards.c.due,
                cards.c.last_review,
                cards.c.created_at,
                cards.c.reps,
                cards.c.lapses,
                cards.c.version.label("card_version"),
                browser_cards.c.deck_id,
                browser_cards.c.tags,
                browser_cards.c.retention,
                browser_cards.c.importance_tier,
                browser_cards.c.suspended,
                browser_cards.c.burial_until,
            )
            .join(
                browser_cards,
                (browser_cards.c.user_id == cards.c.user_id)
                & (browser_cards.c.card_id == cards.c.card_id),
            )
            .where(cards.c.user_id == user_id)
            .order_by(cards.c.card_id)
        )
        if resolved_scope.preset_ids:
            query = query.where(cards.c.preset_id.in_(resolved_scope.preset_ids))
        if resolved_scope.deck_ids:
            query = query.where(
                browser_cards.c.deck_id.in_(
                    _expand_deck_ids(session, user_id, resolved_scope.deck_ids)
                )
            )
        if resolved_scope.card_ids:
            query = query.where(cards.c.card_id.in_(resolved_scope.card_ids))
        if resolved_scope.exclude_card_ids:
            query = query.where(
                cards.c.card_id.not_in(resolved_scope.exclude_card_ids)
            )
        if not resolved_scope.include_new_cards:
            query = query.where(cards.c.state != int(CardState.NEW))
        card_rows = session.execute(query).mappings().all()

        last_ratings = _latest_learning_ratings(
            session,
            user_id,
            card_rows,
        )

    if resolved_scope.tags:
        requested = tuple(tag.casefold() for tag in resolved_scope.tags)
        card_rows = [
            row
            for row in card_rows
            if _tags_match(row["tags"], requested)
        ]

    preset_map: dict[str, PresetConfig] = {}
    for row in preset_rows:
        preset_id = str(row["preset_id"])
        preset_map[preset_id] = PresetConfig(
            preset_id=preset_id,
            parameters=tuple(float(value) for value in row["parameters"]),
            desired_retention=float(row["desired_retention"]),
            learning_steps_seconds=tuple(
                int(value) for value in row["learning_steps"]
            ),
            relearning_steps_seconds=tuple(
                int(value) for value in row["relearning_steps"]
            ),
            maximum_interval_days=int(row["maximum_interval"]),
            enable_fuzzing=bool(row["enable_fuzzing"]),
            version=int(row["version"]),
        )

    try:
        card_states = tuple(
            _card_state(row, today, last_ratings.get(row["card_id"]))
            for row in card_rows
        )
        return MemorySnapshot(
            snapshot_id=snapshot_id or str(uuid4()),
            subject_id=str(user_id),
            created_at=now,
            cards=card_states,
            presets=preset_map,
            source_fingerprint=_fingerprint(
                settings,
                preset_rows,
                card_rows,
                resolved_scope,
                today,
                last_ratings,
            ),
        )
    except InvalidMemorySnapshot as exc:
        raise SnapshotUnavailable(str(exc)) from exc


def _latest_learning_ratings(
    session: Session,
    user_id: UserId,
    card_rows: Sequence[RowMapping],
) -> dict[object, Rating]:
    """The latest submitted rating for each LEARNING/RELEARNING card.

    The optimizer uses it for the plan-time learning row and warns when it is
    omitted. Only learning-state cards need it, so no review history is read for
    NEW or REVIEW cards.
    """

    learning_ids = [
        row["card_id"]
        for row in card_rows
        if int(row["state"])
        in (int(CardState.LEARNING), int(CardState.RELEARNING))
    ]
    if not learning_ids:
        return {}
    ranked = (
        select(
            review_logs.c.card_id,
            review_logs.c.rating,
            func.row_number()
            .over(
                partition_by=review_logs.c.card_id,
                order_by=list(review_log_order(ascending=False)),
            )
            .label("position"),
        )
        .where(
            review_logs.c.user_id == user_id,
            review_logs.c.card_id.in_(learning_ids),
        )
        .subquery()
    )
    rows = session.execute(
        select(ranked.c.card_id, ranked.c.rating).where(
            ranked.c.position == 1
        )
    ).all()
    return {
        row.card_id: Rating(int(row.rating))
        for row in rows
    }


def _card_state(
    row: RowMapping,
    today: date,
    last_rating: Rating | None = None,
) -> CardMemoryState:
    state = CardState(int(row["state"]))
    step = row["step"]
    stability = row["stability"]
    difficulty = row["difficulty"]
    last_review = row["last_review"]
    if state is CardState.NEW:
        step = 0
        stability = None
        difficulty = None
        last_review = None
        last_rating = None
    elif state is CardState.REVIEW:
        step = None
        last_rating = None
    burial_until = row["burial_until"]
    buried = burial_until is not None and str(burial_until) > today.isoformat()
    return CardMemoryState(
        card_id=str(row["card_id"]),
        preset_id=str(row["preset_id"]),
        deck_id=str(row["deck_id"]),
        tags=tuple(str(tag) for tag in row["tags"]),
        state=state,
        step=step,
        stability=stability,
        difficulty=difficulty,
        due_at=row["due"],
        last_review_at=last_review,
        last_rating=last_rating,
        created_at=row["created_at"],
        reps=int(row["reps"]),
        lapses=int(row["lapses"]),
        retention_override=(
            None if row["retention"] is None else float(row["retention"])
        ),
        user_priority=int(row["importance_tier"]),
        suspended=bool(row["suspended"]),
        buried=buried,
    )


def _tags_match(tags: Iterable[object], requested: tuple[str, ...]) -> bool:
    if not requested:
        return True
    actual = tuple(str(tag).casefold() for tag in tags)
    for tag in actual:
        for wanted in requested:
            if tag == wanted or tag.startswith(f"{wanted}::"):
                return True
    return False


def _fingerprint(
    settings: UserSettings,
    preset_rows: Sequence[RowMapping],
    card_rows: Sequence[RowMapping],
    scope: SnapshotScope,
    today: date,
    last_ratings: Mapping[object, Rating],
) -> str:
    payload = {
        "scope": {
            "preset_ids": sorted(str(value) for value in scope.preset_ids),
            "deck_ids": sorted(str(value) for value in scope.deck_ids),
            "card_ids": sorted(str(value) for value in scope.card_ids),
            "tags": sorted(scope.tags),
            "include_new_cards": scope.include_new_cards,
            "exclude_card_ids": sorted(str(value) for value in scope.exclude_card_ids),
        },
        "settings": [settings.timezone, settings.day_start_hour, settings.version],
        "last_ratings": sorted(
            [str(card_id), rating.name]
            for card_id, rating in last_ratings.items()
        ),
        "presets": sorted(
            [str(row["preset_id"]), int(row["version"])] for row in preset_rows
        ),
        "cards": sorted(
            [
                str(row["card_id"]),
                int(row["card_version"]),
                str(row["preset_id"]),
                int(row["state"]),
                row["step"],
                row["stability"],
                row["difficulty"],
                _iso(row["due"]),
                _iso(row["last_review"]),
                int(row["reps"]),
                int(row["lapses"]),
                str(row["deck_id"]),
                sorted(str(tag) for tag in row["tags"]),
                None if row["retention"] is None else float(row["retention"]),
                int(row["importance_tier"]),
                bool(row["suspended"]),
                (
                    row["burial_until"] is not None
                    and str(row["burial_until"]) > today.isoformat()
                ),
                _iso(row["burial_until"]),
            ]
            for row in card_rows
        ),
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return sha256(encoded.encode("utf-8")).hexdigest()


def _iso(value: object) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)
