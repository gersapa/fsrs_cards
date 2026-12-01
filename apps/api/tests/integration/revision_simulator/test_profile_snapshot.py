"""The profile snapshot reads the real library without writing to it."""

from __future__ import annotations

from datetime import UTC, datetime

from fastapi.testclient import TestClient
from revision_planner import CardState

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.exam_optimizer.config import (
    default_config,
    normalize_config,
)
from fsrs_cards_api.infrastructure.exam_optimizer.profile import (
    build_profile_snapshot,
)


def _config(observed_at: datetime) -> dict:
    return normalize_config(
        default_config(), source="profile", observed_at=observed_at
    )


def test_empty_library_has_no_profile_snapshot(context: AppContext) -> None:
    observed_at = datetime(2026, 11, 30, 12, tzinfo=UTC)

    with context.session_factory() as session:
        snapshot = build_profile_snapshot(
            session,
            context.local_profile_id(),
            observed_at,
            _config(observed_at),
        )

    assert snapshot is None


def test_snapshot_maps_cards_and_presets(
    client: TestClient, context: AppContext
) -> None:
    decks = client.get("/v1/decks").json()
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": decks[0]["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
            "importance_tier": "b",
        },
    )
    assert created.status_code == 201, created.text
    observed_at = datetime(2026, 11, 30, 12, tzinfo=UTC)

    with context.session_factory() as session:
        profile = build_profile_snapshot(
            session,
            context.local_profile_id(),
            observed_at,
            _config(observed_at),
        )

    assert profile is not None
    assert len(profile.snapshot.cards) == 1
    card = profile.snapshot.cards[0]
    assert card.state is CardState.NEW
    assert card.user_priority == 2
    assert card.retention_override is None
    assert profile.snapshot.created_at == observed_at
    preset = profile.snapshot.presets[card.preset_id]
    assert preset.desired_retention == 0.8
    assert profile.summary["card_count"] == 1
    assert profile.summary["tier_counts"][1] == {"existing": 0, "unseen": 1}
    assert profile.warnings == ()
    assert profile.snapshot.source_fingerprint
