"""The per-process defaults guard must skip repeat writes but recover."""

from __future__ import annotations

from dataclasses import replace

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.content.unit_of_work import (
    SqlContentUnitOfWorkFactory,
)
from fsrs_cards_api.modules.content.service import ContentService


def test_defaults_guard_skips_repeat_and_recovers_after_deletion(
    context: AppContext,
) -> None:
    service = context.content_service
    user_id = context.local_profile_id()
    service.ensure_defaults(user_id)
    decks = service.list_decks(user_id)
    assert len(decks) == 1

    factory = SqlContentUnitOfWorkFactory(context.session_factory)
    now = context.clock.now_utc()
    with factory() as uow:
        deck = uow.decks.get(user_id, decks[0].id)
        assert deck is not None
        uow.decks.save(
            user_id,
            replace(deck, deleted_at=now, updated_at=now),
        )
        uow.commit()

    # The guard is per process: a deletion made outside this service does not
    # re-open the bootstrap check.
    service.ensure_defaults(user_id)
    assert service.list_decks(user_id) == ()

    fresh = ContentService(factory, context.clock)
    fresh.ensure_defaults(user_id)
    recreated = fresh.list_decks(user_id)
    assert len(recreated) == 1

    # A deletion through this service clears its guard so defaults return.
    fresh.delete_deck(user_id, recreated[0].id)
    fresh.ensure_defaults(user_id)
    assert len(fresh.list_decks(user_id)) == 1
