"""The single local profile is created once and resolved by the composition root."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import func, select

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.local_profile import (
    ensure_local_profile,
    find_local_profile_id,
)

NOW = datetime(2026, 10, 30, 9, 0, tzinfo=UTC)


def test_ensure_local_profile_creates_exactly_one_row(context: AppContext) -> None:
    with context.session_factory() as session:
        assert find_local_profile_id(session) is None

    first = ensure_local_profile(context.session_factory, now=NOW)
    second = ensure_local_profile(context.session_factory, now=NOW)

    assert first == second
    with context.session_factory() as session:
        total = session.execute(select(func.count()).select_from(users)).scalar_one()
        local = session.execute(
            select(users.c.user_id).where(users.c.is_local.is_(True))
        ).scalar_one()
    assert total == 1
    assert local == first
    with context.session_factory() as session:
        assert find_local_profile_id(session) == first


def test_app_context_resolves_and_caches_the_local_profile(context: AppContext) -> None:
    first = context.local_profile_id()
    second = context.local_profile_id()
    assert first == second
    with context.session_factory() as session:
        total = session.execute(select(func.count()).select_from(users)).scalar_one()
    assert total == 1


def test_ensure_local_profile_adopts_a_desktop_profile_name(context: AppContext) -> None:
    first = ensure_local_profile(context.session_factory, now=NOW)
    second = ensure_local_profile(
        context.session_factory,
        now=NOW,
        display_name="Default",
    )
    third = ensure_local_profile(
        context.session_factory,
        now=NOW,
        display_name="Something else",
    )

    assert first == second == third
    with context.session_factory() as session:
        name = session.execute(
            select(users.c.display_name).where(users.c.user_id == first)
        ).scalar_one()
    # The placeholder is replaced once; a later launch does not rename the user.
    assert name == "Default"


def test_ensure_local_profile_uses_the_name_on_insert(context: AppContext) -> None:
    user_id = ensure_local_profile(
        context.session_factory,
        now=NOW,
        display_name="Study",
    )
    with context.session_factory() as session:
        name = session.execute(
            select(users.c.display_name).where(users.c.user_id == user_id)
        ).scalar_one()
    assert name == "Study"
