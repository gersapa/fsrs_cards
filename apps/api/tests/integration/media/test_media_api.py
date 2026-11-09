"""Media HTTP API: upload, serve, list, and deletion protection."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert

import fsrs_cards_api.modules.media.api as media_api
from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.identity.tokens import create_api_token
from fsrs_cards_api.main import create_app
from tests.support import JPEG_1X1, PNG_1X1, WEBP_1X1

NOW = datetime.now(UTC)


def _upload(
    client: TestClient,
    data: bytes = PNG_1X1,
    name: str = "pixel.png",
    mime: str = "image/png",
    **kwargs: object,
) -> object:
    return client.post(
        "/v1/media",
        files={"file": (name, data, mime)},
        **kwargs,  # type: ignore[arg-type]
    )


def _create_deck_note(client: TestClient, media_id: str) -> str:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": f"![x](media:{media_id})", "back": "answer"},
        },
    )
    assert created.status_code == 201, created.text
    return str(created.json()["note_id"])


def test_upload_serve_list_and_conditional_get(client: TestClient) -> None:
    uploaded = _upload(client)
    assert uploaded.status_code == 201, uploaded.text
    body = uploaded.json()
    assert body["mime_type"] == "image/png"
    assert (body["width"], body["height"]) == (1, 1)
    assert body["original_name"] == "pixel.png"

    media_id = body["media_id"]
    fetched = client.get(f"/v1/media/{media_id}/content")
    assert fetched.status_code == 200
    assert fetched.content == PNG_1X1
    assert fetched.headers["content-type"] == "image/png"
    assert fetched.headers["x-content-type-options"] == "nosniff"
    assert fetched.headers["cache-control"] == "private, max-age=0, must-revalidate"
    etag = fetched.headers["etag"]
    assert etag.startswith('"')

    not_modified = client.get(
        f"/v1/media/{media_id}/content",
        headers={"If-None-Match": etag},
    )
    assert not_modified.status_code == 304

    listing = client.get("/v1/media").json()
    assert listing["total_bytes"] == len(PNG_1X1)
    assert listing["items"][0]["usage_count"] == 0


@pytest.mark.parametrize(
    ("data", "name", "mime", "expected"),
    [
        (JPEG_1X1, "photo.jpg", "image/jpeg", "image/jpeg"),
        (WEBP_1X1, "picture.webp", "image/webp", "image/webp"),
    ],
)
def test_jpeg_and_webp_are_served_with_their_detected_type(
    client: TestClient,
    data: bytes,
    name: str,
    mime: str,
    expected: str,
) -> None:
    uploaded = _upload(client, data, name, mime)
    assert uploaded.status_code == 201, uploaded.text
    media_id = uploaded.json()["media_id"]
    fetched = client.get(f"/v1/media/{media_id}/content")
    assert fetched.headers["content-type"] == expected


def test_duplicate_upload_returns_the_existing_row(client: TestClient) -> None:
    first = _upload(client).json()
    second = _upload(client, name="again.png").json()
    assert first["media_id"] == second["media_id"]
    assert len(client.get("/v1/media").json()["items"]) == 1


def test_unsupported_truncated_and_oversize_uploads(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    unsupported = _upload(client, b"GIF89a" + b"\x00" * 30, "anim.gif", "image/gif")
    assert unsupported.status_code == 415
    assert unsupported.json()["error"]["code"] == "unsupported_media_type"

    truncated = _upload(client, b"\x89PNG\r\n\x1a\n\x00\x00", "broken.png", "image/png")
    assert truncated.status_code == 422
    assert truncated.json()["error"]["code"] == "invalid_media"

    monkeypatch.setattr(media_api, "MAX_MEDIA_BYTES", 10)
    oversized = _upload(client, b"x" * 100, "huge.png", "image/png")
    assert oversized.status_code == 413
    assert oversized.json()["error"]["code"] == "media_too_large"


def test_in_use_media_is_protected_until_the_note_is_deleted(
    client: TestClient,
) -> None:
    media_id = _upload(client).json()["media_id"]
    note_id = _create_deck_note(client, media_id)

    refused = client.delete(f"/v1/media/{media_id}")
    assert refused.status_code == 409
    assert refused.json()["error"]["code"] == "media_in_use"

    assert client.delete(f"/v1/notes/{note_id}").status_code == 204
    assert client.delete(f"/v1/media/{media_id}").status_code == 204
    assert client.get(f"/v1/media/{media_id}/content").status_code == 404
    assert client.get("/v1/media").json()["items"] == []


def test_unknown_media_is_not_found(client: TestClient) -> None:
    missing = uuid4()
    assert client.get(f"/v1/media/{missing}/content").status_code == 404
    assert client.delete(f"/v1/media/{missing}").status_code == 404


def _bearer_users(
    database_url: str,
) -> tuple[object, TestClient, dict[str, str], dict[str, str]]:
    context = create_app_context(
        database_url=database_url,
        environment="test",
        auth_mode="bearer",
    )
    alice = UserId(uuid4())
    bob = UserId(uuid4())
    with context.session_factory() as session:
        for user_id, name in ((alice, "Alice"), (bob, "Bob")):
            session.execute(
                insert(users).values(
                    user_id=user_id,
                    display_name=name,
                    is_local=False,
                    created_at=NOW,
                    updated_at=NOW,
                )
            )
        _alice_id, alice_token = create_api_token(
            session, alice, label="alice", now=NOW
        )
        _bob_id, bob_token = create_api_token(session, bob, label="bob", now=NOW)
        session.commit()
    return (
        context,
        TestClient(create_app(context), raise_server_exceptions=False),
        {"Authorization": f"Bearer {alice_token}"},
        {"Authorization": f"Bearer {bob_token}"},
    )


def test_media_is_scoped_to_the_authenticated_user(database_url: str) -> None:
    context, client, alice_headers, bob_headers = _bearer_users(database_url)
    try:
        uploaded = _upload(client, headers=alice_headers)
        assert uploaded.status_code == 201, uploaded.text
        alice_media: UUID = UUID(uploaded.json()["media_id"])

        assert len(client.get("/v1/media", headers=alice_headers).json()["items"]) == 1
        assert client.get("/v1/media", headers=bob_headers).json()["items"] == []

        assert (
            client.get(
                f"/v1/media/{alice_media}/content", headers=bob_headers
            ).status_code
            == 404
        )
        assert (
            client.delete(f"/v1/media/{alice_media}", headers=bob_headers).status_code
            == 404
        )

        bob_upload = _upload(client, name="bob.png", headers=bob_headers)
        assert bob_upload.status_code == 201
        assert UUID(bob_upload.json()["media_id"]) != alice_media
    finally:
        context.dispose()
