"""Fixtures for import/export tests."""

from __future__ import annotations

import pytest
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.service import TransferService
from fsrs_cards_api.modules.reviews.service import ReviewSubmissionService
from fsrs_cards_api.modules.sessions.service import SessionService


@pytest.fixture
def content(context: AppContext) -> ContentService:
    return context.content_service


@pytest.fixture
def user(context: AppContext, content: ContentService) -> UserId:
    user_id = context.local_profile_id()
    content.ensure_defaults(user_id)
    return user_id


@pytest.fixture
def transfer(context: AppContext) -> TransferService:
    return context.transfer_service


@pytest.fixture
def sessions(context: AppContext) -> SessionService:
    return context.session_service


@pytest.fixture
def reviews(context: AppContext) -> ReviewSubmissionService:
    return context.review_service
