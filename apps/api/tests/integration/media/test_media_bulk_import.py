"""Bulk media ingest used by container imports."""

from __future__ import annotations

import pytest
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.modules.media.errors import UnsupportedMediaType
from fsrs_cards_api.modules.media.models import MediaIngestItem
from fsrs_cards_api.modules.media.service import MediaService
from tests.support import PNG_1X1


def test_import_many_dedupes_and_refreshes_the_index_once(
    context: AppContext,
    user: UserId,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service: MediaService = context.media_service
    refreshes: list[UserId] = []
    monkeypatch.setattr(
        service, "_refresh_index", lambda user_id: refreshes.append(user_id)
    )

    results = service.import_many(
        user,
        [
            MediaIngestItem(PNG_1X1, "one.png"),
            MediaIngestItem(PNG_1X1, "again.png"),
        ],
    )

    assert len(results) == 1
    result = next(iter(results.values()))
    assert result.created is True
    assert result.restored is False
    assert refreshes == [user]
    assert service.list_media(user).total == 1


def test_import_many_restores_a_recycled_image(
    context: AppContext,
    user: UserId,
) -> None:
    service: MediaService = context.media_service
    uploaded = service.upload(user, PNG_1X1, "pixel.png")
    service.delete_media(user, uploaded.media_id)
    assert service.list_media(user).total == 0
    assert service.list_media(user, query=None).recycled_count == 1

    results = service.import_many(user, [MediaIngestItem(PNG_1X1, "pixel.png")])
    result = next(iter(results.values()))
    assert result.media_id == uploaded.media_id
    assert result.created is False
    assert result.restored is True
    assert service.list_media(user).total == 1


def test_import_many_rejects_an_invalid_image_without_writing(
    context: AppContext,
    user: UserId,
) -> None:
    service: MediaService = context.media_service
    with pytest.raises(UnsupportedMediaType):
        service.import_many(user, [MediaIngestItem(b"not an image", "bad.png")])
    assert service.list_media(user).total == 0
