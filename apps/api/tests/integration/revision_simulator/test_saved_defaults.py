"""Saved Revision Simulator defaults: save, fold, clear, and isolation."""

from __future__ import annotations

import copy
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import insert

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.models import (
    revision_simulator_defaults,
)
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.modules.reviews.models import SubmitReviewCommand
from fsrs_cards_api.modules.sessions.models import (
    SessionScope,
    SessionSettings,
    StartSessionCommand,
)


def _defaults(client: TestClient) -> dict[str, Any]:
    response = client.get("/v1/revision-simulations/defaults")
    assert response.status_code == 200, response.text
    return response.json()


def _reset_defaults(client: TestClient) -> None:
    for source in ("profile", "synthetic"):
        response = client.delete(f"/v1/revision-simulations/defaults/{source}")
        assert response.status_code == 200, response.text


def _save(
    client: TestClient, source: str, request: dict[str, Any]
) -> dict[str, Any]:
    response = client.put(
        f"/v1/revision-simulations/defaults/{source}",
        json={"request": request},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_save_and_clear_synthetic_default(client: TestClient) -> None:
    _reset_defaults(client)
    shipped = _defaults(client)
    saved = copy.deepcopy(shipped["synthetic"])
    saved["days"] = 3

    body = _save(client, "synthetic", saved)

    assert body["saved"]["synthetic"]["configured"] is True
    assert body["saved"]["synthetic"]["applied"] is True
    assert body["saved"]["synthetic"]["updated_at"]
    assert body["synthetic"]["days"] == 3
    assert body["saved"]["profile"]["configured"] is False
    assert _defaults(client)["synthetic"]["days"] == 3

    cleared = client.delete("/v1/revision-simulations/defaults/synthetic")

    assert cleared.status_code == 200, cleared.text
    body = cleared.json()
    assert body["saved"]["synthetic"] == {
        "configured": False,
        "applied": False,
        "updated_at": None,
    }
    assert body["synthetic"]["days"] == shipped["synthetic"]["days"]
    assert (
        client.delete("/v1/revision-simulations/defaults/synthetic").status_code
        == 200
    )


def test_clear_keeps_the_other_source(client: TestClient) -> None:
    _reset_defaults(client)
    defaults = _defaults(client)
    _save(client, "synthetic", defaults["synthetic"])
    _save(client, "profile", defaults["profile"])

    cleared = client.delete("/v1/revision-simulations/defaults/synthetic")

    assert cleared.status_code == 200, cleared.text
    body = cleared.json()
    assert body["saved"]["synthetic"]["configured"] is False
    assert body["saved"]["profile"]["configured"] is True
    _reset_defaults(client)


def _reviewed_tier_a_card(client: TestClient, context: AppContext) -> None:
    decks = client.get("/v1/decks").json()
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": decks[0]["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
            "importance_tier": "a",
        },
    )
    assert created.status_code == 201, created.text
    user = context.local_profile_id()
    state = context.session_service.start_session(
        user,
        StartSessionCommand(
            scope=SessionScope(),
            settings=SessionSettings(randomization_mode="off"),
            seed=42,
        ),
    )
    item = state.next_item
    assert item is not None
    context.review_service.submit(
        user,
        SubmitReviewCommand(
            session_id=state.session.id,
            card_id=item.card.id,
            rating=3,
            expected_version=item.card.version,
            review_log_id=None,
        ),
    )


def test_profile_save_keeps_collection_values_live(
    client: TestClient, context: AppContext
) -> None:
    _reset_defaults(client)
    _reviewed_tier_a_card(client, context)
    live = _defaults(client)
    assert live["profile_available"] is True
    assert live["profile"]["tiers"][0]["size"] == 1

    saved = copy.deepcopy(live["profile"])
    saved["retention"] = 90
    saved["exam"] = "2027-01-05T08:30"
    saved["collection_size"] = 1500
    for tier in saved["tiers"]:
        tier["size"] = 500
        tier["unseen_count"] = 0
        tier["stability"] = 999.0
        tier["difficulty"] = 9.9

    body = _save(client, "profile", saved)

    assert body["saved"]["profile"]["applied"] is True
    folded = body["profile"]
    assert folded["retention"] == 90
    assert folded["exam"] == "2027-01-05T08:30"
    assert folded["collection_size"] == live["profile"]["collection_size"]
    for index, tier in enumerate(folded["tiers"]):
        live_tier = live["profile"]["tiers"][index]
        assert tier["size"] == live_tier["size"]
        assert tier["unseen_count"] == live_tier["unseen_count"]
        assert tier["stability"] == live_tier["stability"]
        assert tier["difficulty"] == live_tier["difficulty"]
    _reset_defaults(client)


def test_invalid_saved_default_is_rejected(client: TestClient) -> None:
    _reset_defaults(client)
    defaults = _defaults(client)
    invalid = copy.deepcopy(defaults["synthetic"])
    invalid["zone"] = "Not/AZone"

    response = client.put(
        "/v1/revision-simulations/defaults/synthetic",
        json={"request": invalid},
    )

    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "revision_request_invalid"
    assert _defaults(client)["saved"]["synthetic"]["configured"] is False


def test_malformed_saved_row_is_ignored(
    client: TestClient, context: AppContext
) -> None:
    _reset_defaults(client)
    shipped = _defaults(client)
    now = datetime(2026, 12, 1, 12, tzinfo=UTC)
    with context.session_factory() as session:
        session.execute(
            insert(revision_simulator_defaults).values(
                user_id=context.local_profile_id(),
                source="synthetic",
                config_schema_version=1,
                config={"bogus": True},
                updated_at=now,
            )
        )
        session.commit()

    body = _defaults(client)

    assert body["saved"]["synthetic"]["configured"] is True
    assert body["saved"]["synthetic"]["applied"] is False
    assert body["saved"]["synthetic"]["updated_at"]
    assert body["saved_notice"]
    assert body["synthetic"]["days"] == shipped["synthetic"]["days"]
    _reset_defaults(client)


def test_unsupported_saved_format_is_ignored(
    client: TestClient, context: AppContext
) -> None:
    _reset_defaults(client)
    now = datetime(2026, 12, 1, 12, tzinfo=UTC)
    with context.session_factory() as session:
        session.execute(
            insert(revision_simulator_defaults).values(
                user_id=context.local_profile_id(),
                source="synthetic",
                config_schema_version=99,
                config={},
                updated_at=now,
            )
        )
        session.commit()

    body = _defaults(client)

    assert body["saved"]["synthetic"]["configured"] is True
    assert body["saved"]["synthetic"]["applied"] is False
    assert body["saved_notice"]
    _reset_defaults(client)


def test_legacy_saved_row_without_testable_threshold_still_applies(
    client: TestClient, context: AppContext
) -> None:
    _reset_defaults(client)
    config = copy.deepcopy(_defaults(client)["synthetic"])
    config.pop("testable_relearning_after")
    config["days"] = 4
    now = datetime(2026, 12, 1, 12, tzinfo=UTC)
    with context.session_factory() as session:
        session.execute(
            insert(revision_simulator_defaults).values(
                user_id=context.local_profile_id(),
                source="synthetic",
                config_schema_version=1,
                config=config,
                updated_at=now,
            )
        )
        session.commit()

    body = _defaults(client)

    assert body["saved"]["synthetic"]["applied"] is True
    assert body["synthetic"]["days"] == 4
    assert body["synthetic"]["testable_relearning_after"] == 0
    _reset_defaults(client)


def test_legacy_saved_row_without_follow_up_depth_still_applies(
    client: TestClient, context: AppContext
) -> None:
    _reset_defaults(client)
    config = copy.deepcopy(_defaults(client)["synthetic"])
    config.pop("follow_up_depth")
    config["days"] = 6
    now = datetime(2026, 12, 1, 12, tzinfo=UTC)
    with context.session_factory() as session:
        session.execute(
            insert(revision_simulator_defaults).values(
                user_id=context.local_profile_id(),
                source="synthetic",
                config_schema_version=1,
                config=config,
                updated_at=now,
            )
        )
        session.commit()

    body = _defaults(client)

    assert body["saved"]["synthetic"]["applied"] is True
    assert body["synthetic"]["days"] == 6
    assert body["synthetic"]["follow_up_depth"] == 0
    _reset_defaults(client)


def test_legacy_saved_row_with_tier_c_protection_still_applies(
    client: TestClient, context: AppContext
) -> None:
    _reset_defaults(client)
    config = copy.deepcopy(_defaults(client)["synthetic"])
    config["protect_c"] = True
    config["days"] = 5
    now = datetime(2026, 12, 1, 12, tzinfo=UTC)
    with context.session_factory() as session:
        session.execute(
            insert(revision_simulator_defaults).values(
                user_id=context.local_profile_id(),
                source="synthetic",
                config_schema_version=1,
                config=config,
                updated_at=now,
            )
        )
        session.commit()

    body = _defaults(client)

    assert body["saved"]["synthetic"]["applied"] is True
    assert body["saved_notice"] is None
    assert body["synthetic"]["days"] == 5
    assert "protect_c" not in body["synthetic"]
    _reset_defaults(client)


def test_saved_defaults_are_user_scoped(
    client: TestClient, context: AppContext
) -> None:
    _reset_defaults(client)
    now = datetime(2026, 12, 1, 12, tzinfo=UTC)
    other = uuid4()
    with context.session_factory() as session:
        session.execute(
            insert(users).values(
                user_id=other,
                display_name="Other",
                is_local=False,
                is_active=True,
                statistics_rule_version=1,
                created_at=now,
                updated_at=now,
            )
        )
        session.execute(
            insert(revision_simulator_defaults).values(
                user_id=other,
                source="synthetic",
                config_schema_version=1,
                config={},
                updated_at=now,
            )
        )
        session.commit()

    body = _defaults(client)

    assert body["saved"]["synthetic"]["configured"] is False
    with context.session_factory() as session:
        session.execute(
            revision_simulator_defaults.delete().where(
                revision_simulator_defaults.c.user_id == other
            )
        )
        session.execute(users.delete().where(users.c.user_id == other))
        session.commit()
