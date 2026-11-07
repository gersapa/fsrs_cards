"""Fixtures for assistant proposal tests."""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.assistant.service import ProposalService
from fsrs_cards_api.modules.content.service import ContentService


@pytest.fixture
def content(context: AppContext) -> ContentService:
    return context.content_service


@pytest.fixture
def proposals(context: AppContext) -> ProposalService:
    return context.proposal_service


@pytest.fixture
def user(context: AppContext, content: ContentService) -> Iterator[UserId]:
    user_id = context.local_profile_id()
    content.ensure_defaults(user_id)
    yield user_id
