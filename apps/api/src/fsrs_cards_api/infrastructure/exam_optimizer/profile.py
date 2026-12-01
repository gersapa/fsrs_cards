"""Build a read-only snapshot from the active profile library.

Only the columns the planner needs are read: card FSRS state, the selection
metadata (deck, tags, importance tier, suspension), presets, and the profile's
time zone and study-day boundary. Note content is never loaded.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, cast
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from revision_planner import CardMemoryState, CardState, MemorySnapshot, PresetConfig
from sqlalchemy import select
from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.content.models import browser_cards, decks
from fsrs_cards_api.infrastructure.exam_optimizer.config import study_day
from fsrs_cards_api.infrastructure.exam_optimizer.preset import apply_preset_overrides
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards, presets, user_settings

DEFAULT_TIME_ZONE = "UTC"
DEFAULT_DAY_START_HOUR = 4
DEFAULT_EXAM_HOUR = 8
DEFAULT_EXAM_MINUTE = 30
DEFAULT_WINDOW_DAYS = 30
DEFAULT_REVISION_DAYS = 10


@dataclass(frozen=True)
class ProfileSnapshot:
    snapshot: MemorySnapshot
    presets: Mapping[str, PresetConfig]
    deck_factors: tuple[tuple[str, float], ...]
    summary: dict[str, Any]
    warnings: tuple[str, ...]


@dataclass(frozen=True)
class _Deck:
    parent_id: UUID | None
    retention_override: float | None
    factor: float


def _settings_row(session: Session, user_id: UUID) -> tuple[str, int, UUID | None]:
    row = session.execute(
        select(
            user_settings.c.timezone,
            user_settings.c.day_start_hour,
            user_settings.c.default_preset_id,
        ).where(user_settings.c.user_id == user_id)
    ).first()
    if row is None:
        return DEFAULT_TIME_ZONE, DEFAULT_DAY_START_HOUR, None
    zone = str(row.timezone) or DEFAULT_TIME_ZONE
    try:
        ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        zone = DEFAULT_TIME_ZONE
    return zone, int(row.day_start_hour), cast(UUID | None, row.default_preset_id)


def _preset_from_row(row: Any) -> PresetConfig | None:
    parameters = row.parameters
    if not isinstance(parameters, list) or len(parameters) != 21:
        return None
    if any(type(value) not in (int, float) for value in parameters):
        return None
    retention = float(row.desired_retention)
    if not 0 < retention < 1:
        return None
    learning = row.learning_steps
    relearning = row.relearning_steps
    if not isinstance(learning, list) or not isinstance(relearning, list):
        return None
    try:
        return PresetConfig(
            preset_id=str(row.preset_id),
            parameters=tuple(float(value) for value in parameters),
            desired_retention=retention,
            learning_steps_seconds=tuple(int(value) for value in learning),
            relearning_steps_seconds=tuple(int(value) for value in relearning),
            maximum_interval_days=int(row.maximum_interval),
            enable_fuzzing=bool(row.enable_fuzzing),
            version=int(row.version),
        )
    except (TypeError, ValueError):
        return None


def _presets(session: Session, user_id: UUID) -> dict[str, PresetConfig]:
    result: dict[str, PresetConfig] = {}
    rows = session.execute(
        select(
            presets.c.preset_id,
            presets.c.name,
            presets.c.parameters,
            presets.c.desired_retention,
            presets.c.learning_steps,
            presets.c.relearning_steps,
            presets.c.maximum_interval,
            presets.c.enable_fuzzing,
            presets.c.version,
        )
        .where(presets.c.user_id == user_id)
        .order_by(presets.c.created_at, presets.c.preset_id)
    ).all()
    for row in rows:
        preset = _preset_from_row(row)
        if preset is not None:
            result[preset.preset_id] = preset
    return result


def _deck_map(session: Session, user_id: UUID) -> dict[UUID, _Deck]:
    result: dict[UUID, _Deck] = {}
    rows = session.execute(
        select(
            decks.c.deck_id,
            decks.c.parent_deck_id,
            decks.c.retention_override,
            decks.c.branch_importance_tenths,
        ).where(decks.c.user_id == user_id, decks.c.deleted_at.is_(None))
    ).all()
    for row in rows:
        result[cast(UUID, row.deck_id)] = _Deck(
            parent_id=cast(UUID | None, row.parent_deck_id),
            retention_override=cast(float | None, row.retention_override),
            factor=float(row.branch_importance_tenths) / 50.0,
        )
    return result


def _nearest_override(deck_id: UUID | None, deck_map: Mapping[UUID, _Deck]) -> float | None:
    seen: set[UUID] = set()
    current = deck_id
    while current is not None and current not in seen:
        seen.add(current)
        deck = deck_map.get(current)
        if deck is None:
            return None
        if deck.retention_override is not None:
            return deck.retention_override
        current = deck.parent_id
    return None


def _tags(value: object) -> tuple[str, ...]:
    if not isinstance(value, list):
        return ()
    return tuple(str(item) for item in value if isinstance(item, str))


def _fingerprint(
    rows: list[tuple[str, int, str]], preset_map: Mapping[str, PresetConfig]
) -> str:
    payload = {
        "cards": sorted(rows),
        "presets": sorted(
            (preset_id, preset.version, preset.desired_retention)
            for preset_id, preset in preset_map.items()
        ),
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _card_rows(session: Session, user_id: UUID) -> Sequence[Any]:
    return session.execute(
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
            cards.c.retention_override,
            cards.c.version,
            browser_cards.c.deck_id,
            browser_cards.c.tags,
            browser_cards.c.importance_tier,
            browser_cards.c.suspended,
            browser_cards.c.burial_until,
        )
        .select_from(
            cards.join(
                browser_cards,
                (browser_cards.c.user_id == cards.c.user_id)
                & (browser_cards.c.card_id == cards.c.card_id),
            )
        )
        .where(cards.c.user_id == user_id)
        .order_by(cards.c.card_id)
    ).all()


def _buried(value: object, observed_day: date) -> bool:
    if not isinstance(value, str) or not value:
        return False
    try:
        return date.fromisoformat(value) >= observed_day
    except ValueError:
        return False


def build_profile_snapshot(
    session: Session,
    user_id: UUID,
    observed_at: datetime,
    config: Mapping[str, object],
) -> ProfileSnapshot | None:
    """Build the snapshot, or ``None`` when the profile cannot run."""
    zone, day_start_hour, default_preset_id = _settings_row(session, user_id)
    preset_map = _presets(session, user_id)
    if not preset_map:
        return None
    deck_map = _deck_map(session, user_id)
    rows = _card_rows(session, user_id)
    if not rows:
        return None
    observed_day = study_day(observed_at, zone, day_start_hour)
    warnings: list[str] = []
    states: list[CardMemoryState] = []
    fingerprint_rows: list[tuple[str, int, str]] = []
    tier_counts = [{"existing": 0, "unseen": 0} for _ in range(3)]
    stability_sums = [0.0, 0.0, 0.0]
    difficulty_sums = [0.0, 0.0, 0.0]
    studied_counts = [0, 0, 0]
    skipped = 0
    for row in rows:
        preset_id = str(row.preset_id)
        if preset_id not in preset_map:
            skipped += 1
            continue
        try:
            state = CardState(int(row.state))
        except ValueError:
            skipped += 1
            continue
        tier = int(row.importance_tier)
        tier = min(3, max(1, tier))
        stability = None if row.stability is None else float(row.stability)
        difficulty = None if row.difficulty is None else float(row.difficulty)
        step = None if row.step is None else int(row.step)
        reps = int(row.reps)
        lapses = int(row.lapses)
        last_review = cast(datetime | None, row.last_review)
        due = cast(datetime, row.due)
        if state is CardState.NEW:
            step = 0
            stability = None
            difficulty = None
            last_review = None
            due_at = None
        else:
            if (
                stability is None
                or difficulty is None
                or last_review is None
                or reps < 1
                or not 1 <= difficulty <= 10
                or stability <= 0
            ):
                skipped += 1
                continue
            if state is CardState.REVIEW:
                step = None
            elif step is None or step < 0:
                skipped += 1
                continue
            due_at = due
        deck_id = cast(UUID | None, row.deck_id)
        override = cast(float | None, row.retention_override)
        if override is None:
            override = _nearest_override(deck_id, deck_map)
        try:
            card = CardMemoryState(
                card_id=str(row.card_id),
                preset_id=preset_id,
                state=state,
                created_at=cast(datetime, row.created_at),
                deck_id=str(deck_id) if deck_id is not None else None,
                tags=_tags(row.tags),
                step=step,
                stability=stability,
                difficulty=difficulty,
                due_at=due_at,
                last_review_at=last_review,
                reps=reps,
                lapses=lapses,
                retention_override=override,
                user_priority=tier,
                suspended=bool(row.suspended),
                buried=_buried(row.burial_until, observed_day),
            )
        except ValueError:
            skipped += 1
            continue
        states.append(card)
        fingerprint_rows.append((card.card_id, int(row.version), preset_id))
        if state is CardState.NEW:
            tier_counts[tier - 1]["unseen"] += 1
        else:
            tier_counts[tier - 1]["existing"] += 1
            studied_counts[tier - 1] += 1
            stability_sums[tier - 1] += stability or 0.0
            difficulty_sums[tier - 1] += difficulty or 0.0
    if not states:
        return None
    effective_presets = (
        apply_preset_overrides(preset_map, config)
        if config.get("source") == "profile"
        else preset_map
    )
    snapshot = MemorySnapshot(
        snapshot_id=f"profile-{user_id}-{uuid4()}",
        subject_id=str(user_id),
        created_at=observed_at,
        cards=tuple(states),
        presets=effective_presets,
        source_fingerprint=_fingerprint(fingerprint_rows, effective_presets),
    )
    if skipped:
        warnings.append(f"{skipped} card(s) were skipped because their state or preset was unusable.")
    deck_factors = tuple(
        (str(deck_id), deck.factor) for deck_id, deck in sorted(deck_map.items())
    )
    default_preset = (
        effective_presets.get(str(default_preset_id))
        if default_preset_id is not None
        else None
    )
    if default_preset is None:
        default_preset = next(iter(effective_presets.values()))
    summary = {
        "card_count": len(states),
        "tier_counts": tier_counts,
        "studied_counts": studied_counts,
        "stability_means": [
            stability_sums[index] / studied_counts[index] if studied_counts[index] else 0.0
            for index in range(3)
        ],
        "difficulty_means": [
            difficulty_sums[index] / studied_counts[index] if studied_counts[index] else 0.0
            for index in range(3)
        ],
        "deck_count": len(deck_map),
        "deck_factors": [[deck_id, factor] for deck_id, factor in deck_factors],
        "preset_count": len(preset_map),
        "preset_name": default_preset.preset_id,
        "preset": {
            "preset_id": default_preset.preset_id,
            "parameters": list(default_preset.parameters),
            "desired_retention": default_preset.desired_retention,
            "learning_steps_seconds": list(default_preset.learning_steps_seconds),
            "relearning_steps_seconds": list(default_preset.relearning_steps_seconds),
            "maximum_interval_days": default_preset.maximum_interval_days,
            "enable_fuzzing": default_preset.enable_fuzzing,
            "version": default_preset.version,
        },
        "time_zone": zone,
        "day_start_hour": day_start_hour,
        "current_study_day": observed_day.isoformat(),
        "warnings": warnings,
    }
    return ProfileSnapshot(
        snapshot=snapshot,
        presets=effective_presets,
        deck_factors=deck_factors,
        summary=summary,
        warnings=tuple(warnings),
    )


def build_profile_defaults(
    session: Session, user_id: UUID, observed_at: datetime
) -> dict[str, Any] | None:
    """A light profile summary and starting scenario for the defaults endpoint."""
    zone, day_start_hour, default_preset_id = _settings_row(session, user_id)
    preset_map = _presets(session, user_id)
    if not preset_map:
        return None
    rows = session.execute(
        select(
            browser_cards.c.importance_tier,
            cards.c.state,
            cards.c.stability,
            cards.c.difficulty,
        )
        .select_from(
            cards.join(
                browser_cards,
                (browser_cards.c.user_id == cards.c.user_id)
                & (browser_cards.c.card_id == cards.c.card_id),
            )
        )
        .where(cards.c.user_id == user_id)
    ).all()
    if not rows:
        return None
    tier_counts = [{"existing": 0, "unseen": 0} for _ in range(3)]
    stability_sums = [0.0, 0.0, 0.0]
    difficulty_sums = [0.0, 0.0, 0.0]
    studied_counts = [0, 0, 0]
    for row in rows:
        tier = min(3, max(1, int(row.importance_tier)))
        if int(row.state) == int(CardState.NEW):
            tier_counts[tier - 1]["unseen"] += 1
            continue
        tier_counts[tier - 1]["existing"] += 1
        studied_counts[tier - 1] += 1
        if row.stability is not None:
            stability_sums[tier - 1] += float(row.stability)
        if row.difficulty is not None:
            difficulty_sums[tier - 1] += float(row.difficulty)
    deck_map = _deck_map(session, user_id)
    default_preset = (
        preset_map.get(str(default_preset_id))
        if default_preset_id is not None
        else None
    )
    if default_preset is None:
        default_preset = next(iter(preset_map.values()))
    observed_day = study_day(observed_at, zone, day_start_hour)
    exam_day = observed_day + timedelta(days=DEFAULT_WINDOW_DAYS)
    exam = datetime.combine(
        exam_day, time(DEFAULT_EXAM_HOUR, DEFAULT_EXAM_MINUTE), ZoneInfo(zone)
    )
    return {
        "summary": {
            "card_count": len(rows),
            "tier_counts": tier_counts,
            "studied_counts": studied_counts,
            "stability_means": [
                stability_sums[index] / studied_counts[index]
                if studied_counts[index]
                else 0.0
                for index in range(3)
            ],
            "difficulty_means": [
                difficulty_sums[index] / studied_counts[index]
                if studied_counts[index]
                else 0.0
                for index in range(3)
            ],
            "deck_count": len(deck_map),
            "deck_factors": [
                [str(deck_id), deck.factor] for deck_id, deck in sorted(deck_map.items())
            ],
            "preset_count": len(preset_map),
            "preset_name": default_preset.preset_id,
            "preset": {
                "preset_id": default_preset.preset_id,
                "parameters": list(default_preset.parameters),
                "desired_retention": default_preset.desired_retention,
                "learning_steps_seconds": list(default_preset.learning_steps_seconds),
                "relearning_steps_seconds": list(default_preset.relearning_steps_seconds),
                "maximum_interval_days": default_preset.maximum_interval_days,
                "enable_fuzzing": default_preset.enable_fuzzing,
                "version": default_preset.version,
            },
            "time_zone": zone,
            "day_start_hour": day_start_hour,
            "current_study_day": observed_day.isoformat(),
            "default_exam": exam.strftime("%Y-%m-%dT%H:%M"),
            "warnings": [],
        },
        "deck_factors": [
            [str(deck_id), deck.factor] for deck_id, deck in sorted(deck_map.items())
        ],
        "revision_days": DEFAULT_REVISION_DAYS,
    }


def profile_available(session: Session, user_id: UUID) -> bool:
    return build_profile_defaults(session, user_id, datetime.now(UTC)) is not None


__all__ = [
    "ProfileSnapshot",
    "build_profile_defaults",
    "build_profile_snapshot",
    "profile_available",
]
