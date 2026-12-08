"""Media HTTP API: upload, serve, list, and deletion protection."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId
from httpx import Response
from sqlalchemy import insert

import fsrs_cards_api.modules.media.api as media_api
from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.identity.tokens import create_api_token
from fsrs_cards_api.modules.content.models import CreateNoteCommand
from fsrs_cards_api.modules.content.service import ContentService
from tests.support import (
    JPEG_1X1,
    PNG_1X1,
    SVG_DIAGRAM,
    WEBP_1X1,
    mp3_cbr,
    mp4_with_video,
    png_with_dimensions,
)

NOW = datetime.now(UTC)


def _upload(
    client: TestClient,
    data: bytes = PNG_1X1,
    name: str = "pixel.png",
    mime: str = "image/png",
    **kwargs: object,
) -> Response:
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


def test_svg_is_served_with_a_script_blocking_policy(client: TestClient) -> None:
    uploaded = _upload(client, SVG_DIAGRAM, "diagram.svg", "image/svg+xml")
    assert uploaded.status_code == 201, uploaded.text
    body = uploaded.json()
    assert (body["mime_type"], body["width"], body["height"]) == (
        "image/svg+xml",
        320,
        160,
    )
    fetched = client.get(f"/v1/media/{body['media_id']}/content")
    assert fetched.status_code == 200
    assert fetched.content == SVG_DIAGRAM
    assert fetched.headers["content-type"] == "image/svg+xml"
    policy = fetched.headers["content-security-policy"]
    assert "script-src 'none'" in policy
    assert "default-src 'none'" in policy


def test_video_and_audio_upload_and_serve(client: TestClient) -> None:
    video = _upload(
        client,
        mp4_with_video(320, 240, 1000),
        "clip.mp4",
        "video/mp4",
    )
    assert video.status_code == 201, video.text
    video_body = video.json()
    assert (video_body["mime_type"], video_body["kind"]) == (
        "video/mp4",
        "video",
    )
    assert (
        video_body["width"],
        video_body["height"],
        video_body["duration_ms"],
    ) == (320, 240, 1000)
    served = client.get(f"/v1/media/{video_body['media_id']}/content")
    assert served.status_code == 200
    assert served.headers["content-type"] == "video/mp4"

    # The declared multipart type is ignored; content decides.
    audio = _upload(client, mp3_cbr(4), "voice.mp3", "application/octet-stream")
    assert audio.status_code == 201, audio.text
    audio_body = audio.json()
    assert (audio_body["mime_type"], audio_body["kind"]) == (
        "audio/mpeg",
        "audio",
    )
    assert audio_body["width"] is None and audio_body["height"] is None
    assert audio_body["duration_ms"] is not None
    served_audio = client.get(f"/v1/media/{audio_body['media_id']}/content")
    assert served_audio.status_code == 200
    assert served_audio.headers["content-type"] == "audio/mpeg"

    assert client.get("/v1/media?kind=video").json()["total"] == 1
    assert client.get("/v1/media?kind=audio").json()["total"] == 1
    assert client.get("/v1/media?kind=image").json()["total"] == 0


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

    monkeypatch.setattr(media_api, "MAX_UPLOAD_BYTES", 10)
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
    assert client.get(f"/v1/media/{media_id}/content").status_code == 200
    assert client.get("/v1/media").json()["items"] == []
    bin_rows = client.get("/v1/media?deleted=true").json()["items"]
    assert [row["media_id"] for row in bin_rows] == [media_id]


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
            client.get(f"/v1/media/{alice_media}", headers=bob_headers).status_code
            == 404
        )
        assert (
            client.get(
                f"/v1/media/{alice_media}/tag-suggestions",
                headers=bob_headers,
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


def _note_using(
    content: ContentService,
    user: UserId,
    media_id: UUID,
    *,
    title: str,
) -> UUID:
    deck = content.list_decks(user)[0]
    view = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck.id,
            fields={"front": title, "back": f"media:{media_id}"},
        ),
    )
    return view.note.id


def _uploads(
    client: TestClient,
    names: tuple[str, ...],
) -> list[UUID]:
    media_ids: list[UUID] = []
    for index, name in enumerate(names):
        response = _upload(
            client,
            png_with_dimensions(10 + index, 10),
            name,
        )
        assert response.status_code == 201, response.text
        media_ids.append(UUID(response.json()["media_id"]))
    return media_ids


def test_upload_response_includes_kind(client: TestClient) -> None:
    uploaded = _upload(client)
    assert uploaded.status_code == 201
    assert uploaded.json()["kind"] == "image"


def test_list_filters_sorts_and_pages(client: TestClient) -> None:
    _uploads(client, ("c.png", "a.png", "b.png"))

    first = client.get("/v1/media?sort=name&direction=asc&limit=2")
    assert first.status_code == 200, first.text
    body = first.json()
    assert [item["original_name"] for item in body["items"]] == ["a.png", "b.png"]
    assert (body["total"], body["offset"], body["limit"]) == (3, 0, 2)
    assert body["kind_counts"] == {"all": 3, "image": 3, "audio": 0, "video": 0}
    assert body["unused_count"] == 3

    second = client.get("/v1/media?sort=name&direction=asc&limit=2&offset=2")
    assert [item["original_name"] for item in second.json()["items"]] == ["c.png"]
    assert (second.json()["total"], second.json()["offset"]) == (3, 2)


def test_list_filters_by_usage_kind_and_name(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    media_ids = _uploads(client, ("used.png", "free.png"))
    _note_using(content, user, media_ids[0], title="Uses it")

    used = client.get("/v1/media?usage=used").json()
    assert [item["original_name"] for item in used["items"]] == ["used.png"]

    unused = client.get("/v1/media?usage=unused").json()
    assert [item["original_name"] for item in unused["items"]] == ["free.png"]

    searched = client.get("/v1/media?q=USED").json()
    assert [item["original_name"] for item in searched["items"]] == ["used.png"]

    images = client.get("/v1/media?kind=image").json()
    assert images["total"] == 2
    audio = client.get("/v1/media?kind=audio").json()
    assert (audio["total"], audio["items"]) == (0, [])


def test_invalid_list_parameters_return_422(client: TestClient) -> None:
    for query in (
        "sort=unknown",
        "direction=sideways",
        "kind=document",
        "usage=maybe",
        "limit=0",
        "limit=201",
        "offset=-1",
    ):
        assert client.get(f"/v1/media?{query}").status_code == 422, query


def test_detail_lists_used_by_notes(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    media_id = _uploads(client, ("pixel.png",))[0]
    _note_using(content, user, media_id, title="Spanish verbs")

    response = client.get(f"/v1/media/{media_id}")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["usage_count"] == 1
    assert body["used_by_truncated"] is False
    assert body["used_by"][0]["title"] == "Spanish verbs"
    assert body["used_by"][0]["deck_path"] == content.list_decks(user)[0].name

    assert client.get(f"/v1/media/{uuid4()}").status_code == 404


def test_bulk_delete_keeps_used_rows(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    used, free_a, free_b = _uploads(
        client,
        ("used.png", "free-a.png", "free-b.png"),
    )
    _note_using(content, user, used, title="Keeps it")
    missing = uuid4()

    response = client.post(
        "/v1/media/bulk-delete",
        json={"media_ids": [str(used), str(free_a), str(free_b), str(missing)]},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body["deleted"]) == {str(free_a), str(free_b)}
    assert body["in_use"] == [str(used)]
    assert body["missing"] == [str(missing)]
    assert client.get(f"/v1/media/{used}").json()["usage_count"] == 1
    assert client.get(f"/v1/media/{free_a}").status_code == 404


def test_delete_unused_respects_kind_and_search(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    keep, drop_a, drop_b = _uploads(
        client,
        ("keep.png", "drop-a.png", "drop-b.png"),
    )
    _note_using(content, user, keep, title="Keeps it")

    response = client.post(
        "/v1/media/delete-unused",
        json={"kind": "image", "q": "drop"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body["deleted"]) == {str(drop_a), str(drop_b)}
    assert body["in_use"] == []
    assert client.get(f"/v1/media/{keep}").status_code == 200

    second = client.post("/v1/media/delete-unused", json={}).json()
    assert second["deleted"] == []
    assert second["in_use"] == [str(keep)]


def test_rename_keeps_note_references_and_tags_are_editable(
    client: TestClient,
) -> None:
    media_id = _upload(client).json()["media_id"]
    note_id = _create_deck_note(client, media_id)

    renamed = client.patch(
        f"/v1/media/{media_id}",
        json={"original_name": "renamed image.png"},
    )
    assert renamed.status_code == 200, renamed.text
    body = renamed.json()
    assert body["original_name"] == "renamed image.png"
    assert body["tags"] == []
    assert body["usage_count"] == 1
    assert body["used_by"][0]["note_id"] == note_id
    assert client.get(f"/v1/media/{media_id}/content").status_code == 200
    note = client.get(f"/v1/notes/{note_id}").json()
    assert note["fields"]["front"] == f"![x](media:{media_id})"

    tagged = client.patch(
        f"/v1/media/{media_id}",
        json={"tags": ["Anatomy", "  heart   "]},
    )
    assert tagged.status_code == 200, tagged.text
    assert tagged.json()["tags"] == ["anatomy", "heart"]

    listing = client.get("/v1/media").json()
    assert listing["items"][0]["tags"] == ["anatomy", "heart"]
    assert listing["tag_counts"] == [
        {"tag": "anatomy", "count": 1},
        {"tag": "heart", "count": 1},
    ]

    filtered = client.get(
        "/v1/media",
        params=[("tags", "anatomy"), ("tags", "heart")],
    )
    assert filtered.status_code == 200, filtered.text
    assert filtered.json()["total"] == 1
    assert client.get("/v1/media", params={"tags": "missing"}).json()["total"] == 0

    search = client.get("/v1/media", params={"q": "anat"}).json()
    assert search["total"] == 1

    all_tags = client.get("/v1/media/tags")
    assert all_tags.status_code == 200, all_tags.text
    assert all_tags.json() == [
        {"tag": "anatomy", "count": 1},
        {"tag": "heart", "count": 1},
    ]


def test_bulk_tags_and_global_tag_management(client: TestClient) -> None:
    first, second = (
        str(value) for value in _uploads(client, ("first.png", "second.png"))
    )
    client.patch(f"/v1/media/{first}", json={"tags": ["old", "keep"]})
    client.patch(f"/v1/media/{second}", json={"tags": ["old"]})

    response = client.post(
        "/v1/media/bulk-tags",
        json={"media_ids": [first, second], "add": ["shared"], "remove": ["old"]},
    )
    assert response.status_code == 200, response.text
    assert set(response.json()["updated"]) == {first, second}
    assert response.json()["missing"] == []
    assert client.get(f"/v1/media/{first}").json()["tags"] == ["keep", "shared"]
    assert client.get(f"/v1/media/{second}").json()["tags"] == ["shared"]

    renamed = client.post(
        "/v1/media/tags/rename",
        json={"from": "shared", "to": "keep"},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["affected"] == 2
    assert client.get(f"/v1/media/{second}").json()["tags"] == ["keep"]

    deleted = client.post("/v1/media/tags/delete", json={"tag": "keep"})
    assert deleted.status_code == 200, deleted.text
    assert deleted.json()["affected"] == 2
    assert client.get("/v1/media/tags").json() == []


def test_media_metadata_validation_and_tag_cleanup(client: TestClient) -> None:
    media_id = _upload(client).json()["media_id"]

    assert client.patch(f"/v1/media/{media_id}", json={}).status_code == 422
    assert (
        client.patch(
            f"/v1/media/{media_id}", json={"original_name": ""}
        ).status_code
        == 422
    )
    assert (
        client.patch(
            f"/v1/media/{media_id}", json={"original_name": "a/b.png"}
        ).status_code
        == 422
    )
    assert (
        client.patch(
            f"/v1/media/{media_id}", json={"tags": ["x" * 65]}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/v1/media/bulk-tags",
            json={"media_ids": [media_id], "add": ["same"], "remove": ["same"]},
        ).status_code
        == 422
    )

    client.patch(f"/v1/media/{media_id}", json={"tags": ["temporary"]})
    assert client.delete(f"/v1/media/{media_id}").status_code == 204
    assert client.get("/v1/media/tags").json() == []


def test_soft_delete_restore_purge_and_empty_recycle_bin(client: TestClient) -> None:
    first, second = _uploads(client, ("recycle-a.png", "recycle-b.png"))

    assert client.delete(f"/v1/media/{first}").status_code == 204
    active = client.get("/v1/media").json()
    assert [row["media_id"] for row in active["items"]] == [str(second)]
    bin_rows = client.get("/v1/media?deleted=true").json()
    assert bin_rows["total"] == 1
    assert bin_rows["recycled_count"] == 1
    assert bin_rows["items"][0]["media_id"] == str(first)
    assert bin_rows["items"][0]["deleted_at"] is not None
    assert client.get(f"/v1/media/{first}/content").status_code == 200
    assert client.get(f"/v1/media/{first}").status_code == 404
    detail = client.get(f"/v1/media/{first}?include_deleted=true")
    assert detail.status_code == 200
    assert detail.json()["deleted_at"] is not None

    restored = client.post("/v1/media/restore", json={"media_ids": [str(first)]})
    assert restored.status_code == 200, restored.text
    assert restored.json()["restored"] == [str(first)]
    assert client.get("/v1/media?deleted=true").json()["total"] == 0
    assert any(
        row["media_id"] == str(first)
        for row in client.get("/v1/media").json()["items"]
    )

    assert client.delete(f"/v1/media/{first}").status_code == 204
    assert client.delete(f"/v1/media/{second}").status_code == 204
    emptied = client.post("/v1/media/recycle/empty")
    assert emptied.status_code == 200, emptied.text
    assert set(emptied.json()["purged"]) == {str(first), str(second)}
    assert client.get("/v1/media?deleted=true").json()["total"] == 0
    assert client.get(f"/v1/media/{first}/content").status_code == 404


def test_purge_reports_active_and_missing_ids_without_deleting_them(
    client: TestClient,
) -> None:
    media_id = _upload(client).json()["media_id"]
    missing = str(uuid4())

    purged = client.post(
        "/v1/media/purge",
        json={"media_ids": [media_id, missing]},
    )
    assert purged.status_code == 200, purged.text
    assert purged.json()["purged"] == []
    assert set(purged.json()["missing"]) == {media_id, missing}
    assert client.get(f"/v1/media/{media_id}/content").status_code == 200

    restored = client.post(
        "/v1/media/restore",
        json={"media_ids": [media_id]},
    )
    assert restored.json()["restored"] == []


def test_bin_preserves_tags_and_upload_dedupe_restores(
    client: TestClient,
) -> None:
    media_id = _upload(client, name="tagged.png").json()["media_id"]
    client.patch(f"/v1/media/{media_id}", json={"tags": ["anatomy"]})
    client.delete(f"/v1/media/{media_id}")

    # Active tag counts exclude frozen bin tags.
    assert client.get("/v1/media/tags").json() == []
    bin_row = client.get("/v1/media?deleted=true").json()["items"][0]
    assert bin_row["tags"] == ["anatomy"]

    reuploaded = _upload(client, name="same-bytes.png")
    assert reuploaded.status_code == 201
    assert reuploaded.json()["media_id"] == media_id
    assert client.get("/v1/media?deleted=true").json()["total"] == 0
    detail = client.get(f"/v1/media/{media_id}").json()
    assert detail["tags"] == ["anatomy"]


def test_bulk_delete_and_delete_unused_move_to_the_bin(client: TestClient) -> None:
    first, second = _uploads(client, ("move-a.png", "move-b.png"))
    result = client.post(
        "/v1/media/bulk-delete",
        json={"media_ids": [str(first), str(second)]},
    )
    assert result.status_code == 200, result.text
    assert set(result.json()["deleted"]) == {str(first), str(second)}
    assert client.get("/v1/media?deleted=true").json()["total"] == 2

    client.post("/v1/media/recycle/empty")
    unused = _uploads(client, ("unused-move.png",))[0]
    moved = client.post("/v1/media/delete-unused", json={"q": "unused-move"})
    assert moved.status_code == 200, moved.text
    assert moved.json()["deleted"] == [str(unused)]
    assert client.get("/v1/media?deleted=true").json()["total"] == 1


def test_media_tag_suggestions_are_read_only_and_active_only(
    client: TestClient,
) -> None:
    target = _upload(client, name="heart_chambers.png").json()["media_id"]
    other = _upload(client, data=JPEG_1X1, name="other.jpg").json()["media_id"]
    client.patch(f"/v1/media/{target}", json={"tags": ["existing"]})
    client.patch(
        f"/v1/media/{other}",
        json={"tags": ["anatomy", "cardiology", "heart"]},
    )
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {
                "front": f"Cardiac ventricles ![heart](media:{target})",
                "back": f"![other](media:{other})",
            },
            "tags": ["cardiology"],
        },
    )
    assert note.status_code == 201, note.text

    response = client.get(f"/v1/media/{target}/tag-suggestions")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["mode"] == "lexical"
    assert [item["tag"] for item in body["items"]] == [
        "heart",
        "cardiology",
        "anatomy",
    ]
    assert body["items"][0]["tier"] == "named"
    assert body["items"][1]["reason"] == "note_tag"
    assert body["items"][2]["tier"] == "cooccurrence"
    assert "existing" not in {item["tag"] for item in body["items"]}

    detail = client.get(f"/v1/media/{target}").json()
    assert detail["tags"] == ["existing"]
    lexical = client.get(
        f"/v1/media/{target}/tag-suggestions"
        "?limit=2&semantic=false&semantic_min_score=0.5"
        "&semantic_limit=0&note_limit=2"
    )
    assert lexical.status_code == 200, lexical.text
    assert lexical.json()["mode"] == "lexical"
    for query in (
        "limit=0",
        "semantic_min_score=2",
        "semantic_limit=9",
        "note_limit=0",
    ):
        assert client.get(
            f"/v1/media/{target}/tag-suggestions?{query}"
        ).status_code == 422

    unused = _upload(
        client, data=WEBP_1X1, name="unused-suggest.webp"
    ).json()["media_id"]
    assert client.delete(f"/v1/media/{unused}").status_code == 204
    assert client.get(f"/v1/media/{unused}/tag-suggestions").status_code == 404
