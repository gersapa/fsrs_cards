"""Build the Revision Simulator defaults served to the pane."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any, cast
from uuid import UUID

from sqlalchemy.orm import Session

from fsrs_cards_api.infrastructure.exam_optimizer.config import (
    default_config,
    fold_pre_revision,
    normalize_config,
)
from fsrs_cards_api.infrastructure.exam_optimizer.profile import (
    build_profile_defaults,
)
from fsrs_cards_api.infrastructure.exam_optimizer.settings import settings_document
from fsrs_cards_api.modules.revision_simulator.models import (
    SAVED_DEFAULT_SCHEMA_VERSION,
    SavedRevisionSimulationDefault,
)

SCORING_WORKERS = (1, 4, 8)
DEFAULT_SCORING_WORKERS = 8

SAVED_SOURCES = ("profile", "synthetic")
_PROFILE_LOCKED_KEYS = frozenset({"collection_size", "day_start_hour"})
_PROFILE_LOCKED_TIER_KEYS = frozenset(
    {"size", "unseen_count", "stability", "difficulty"}
)


def merge_saved_default(
    derived: dict[str, Any],
    saved_config: Mapping[str, Any],
    source: str,
) -> dict[str, Any]:
    """Overlay a saved request on fresh derived defaults.

    A profile's collection-derived values always come from the live profile; the
    saved config supplies everything the user can edit. Synthetic configs replace
    the derived values wholesale.
    """
    saved = dict(saved_config)
    fold_pre_revision(saved)
    if source == "synthetic":
        return saved
    merged: dict[str, Any] = {**derived, **saved}
    for key in _PROFILE_LOCKED_KEYS:
        merged[key] = derived[key]
    derived_tiers = cast(list[dict[str, Any]], derived["tiers"])
    saved_tiers = saved.get("tiers")
    tiers: list[dict[str, Any]] = []
    for index, derived_tier in enumerate(derived_tiers):
        saved_tier: Mapping[str, Any] = {}
        if isinstance(saved_tiers, list) and index < len(saved_tiers):
            candidate = saved_tiers[index]
            if isinstance(candidate, Mapping):
                saved_tier = candidate
        tier = {**derived_tier, **saved_tier}
        for key in _PROFILE_LOCKED_TIER_KEYS:
            tier[key] = derived_tier[key]
        tiers.append(tier)
    merged["tiers"] = tiers
    return merged


def _saved_state(
    row: SavedRevisionSimulationDefault | None,
    *,
    applied: bool,
) -> dict[str, Any]:
    return {
        "configured": row is not None,
        "applied": applied,
        "updated_at": row.updated_at.isoformat() if row is not None else None,
    }


def format_steps(seconds: object) -> str:
    if not isinstance(seconds, list) or not seconds:
        return ""
    parts: list[str] = []
    for value in seconds:
        if type(value) is not int or value <= 0:
            continue
        if value % 3600 == 0:
            parts.append(f"{value // 3600}h")
        elif value % 60 == 0:
            parts.append(f"{value // 60}m")
        else:
            parts.append(f"{value}s")
    return ", ".join(parts)


def _profile_config(summary: dict[str, Any]) -> dict[str, Any]:
    config = default_config()
    counts = cast(list[dict[str, int]], summary["tier_counts"])
    means = cast(list[float], summary["stability_means"])
    difficulties = cast(list[float], summary["difficulty_means"])
    preset = cast(dict[str, Any], summary["preset"])
    tiers = cast(list[dict[str, Any]], config["tiers"])
    for index, tier in enumerate(tiers):
        tier["size"] = counts[index]["existing"]
        tier["unseen_count"] = counts[index]["unseen"]
        tier["stability"] = means[index] or 0.0
        tier["difficulty"] = difficulties[index] or 5.0
    config["collection_size"] = sum(
        counts[index]["existing"] + counts[index]["unseen"] for index in range(3)
    )
    config["zone"] = summary["time_zone"]
    config["day_start_hour"] = summary["day_start_hour"]
    config["exam"] = summary["default_exam"]
    config["retention"] = round(float(preset["desired_retention"]) * 100, 4)
    config["learning"] = format_steps(preset["learning_steps_seconds"])
    config["relearning"] = format_steps(preset["relearning_steps_seconds"])
    config["source"] = "profile"
    return config


def build_defaults(
    session: Session,
    user_id: UUID,
    observed_at: datetime,
    *,
    saved: Sequence[SavedRevisionSimulationDefault] = (),
) -> dict[str, Any]:
    document = settings_document()
    synthetic = default_config()
    synthetic["observed_at"] = observed_at.isoformat()
    profile_summary = build_profile_defaults(session, user_id, observed_at)
    if profile_summary is None:
        profile = default_config()
        profile["source"] = "profile"
        profile["observed_at"] = observed_at.isoformat()
        notice = (
            "The profile has no active cards or usable preset. "
            "Simulator defaults will be used."
        )
        available = False
    else:
        profile = _profile_config(cast(dict[str, Any], profile_summary["summary"]))
        profile["observed_at"] = observed_at.isoformat()
        notice = None
        available = True

    rows: dict[str, SavedRevisionSimulationDefault] = {
        row.source: row for row in saved
    }
    applied = {source: False for source in SAVED_SOURCES}
    notices: list[str] = []
    for source in SAVED_SOURCES:
        row = rows.get(source)
        if row is None:
            continue
        if row.config_schema_version != SAVED_DEFAULT_SCHEMA_VERSION:
            notices.append(
                f"Your saved {source} default uses an unsupported format; "
                "the derived defaults were used."
            )
            continue
        derived = profile if source == "profile" else synthetic
        try:
            normalized = normalize_config(
                merge_saved_default(derived, row.config, source),
                source=source,
                observed_at=observed_at,
            )
        except (TypeError, ValueError):
            notices.append(
                f"Your saved {source} default could not be applied; "
                "the derived defaults were used."
            )
            continue
        if source == "profile":
            profile = normalized
        else:
            synthetic = normalized
        applied[source] = True

    return {
        **document,
        "synthetic": synthetic,
        "profile": profile,
        "profile_available": available,
        "profile_notice": notice,
        "profile_summary": (
            profile_summary["summary"] if profile_summary is not None else None
        ),
        "scoring_workers": list(SCORING_WORKERS),
        "default_scoring_workers": DEFAULT_SCORING_WORKERS,
        "source": "profile" if available else "synthetic",
        "observed_at": observed_at.isoformat(),
        "saved": {
            source: _saved_state(rows.get(source), applied=applied[source])
            for source in SAVED_SOURCES
        },
        "saved_notice": " ".join(notices) or None,
    }


__all__ = [
    "DEFAULT_SCORING_WORKERS",
    "SCORING_WORKERS",
    "build_defaults",
    "format_steps",
    "merge_saved_default",
]
