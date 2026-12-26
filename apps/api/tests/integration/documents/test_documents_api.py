"""HTTP contract for standalone ad hoc documents."""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId
from sqlalchemy import insert

from fsrs_cards_api.app_factory import create_app
from fsrs_cards_api.composition import create_app_context
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.identity.tokens import create_api_token

NOW = datetime.now(UTC)


def _bearer_users(database_url: str) -> tuple[TestClient, dict[str, str], dict[str, str]]:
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
        TestClient(create_app(context), raise_server_exceptions=False),
        {"Authorization": f"Bearer {alice_token}"},
        {"Authorization": f"Bearer {bob_token}"},
    )


def test_document_crud_flow(client: TestClient) -> None:
    created = client.post(
        "/v1/documents",
        json={"title": "Reading notes", "body": "# Heading\n\nBody text"},
    )
    assert created.status_code == 201, created.text
    document = created.json()
    document_id = document["document_id"]
    assert document["title"] == "Reading notes"
    assert document["body"] == "# Heading\n\nBody text"
    assert document["context"] == ""
    assert document["summary"] == ""
    assert document["comments"] == ""
    assert document["source"] == ""
    assert document["tags"] == []
    assert document["created_at"]
    assert document["updated_at"]

    listed = client.get("/v1/documents")
    assert listed.status_code == 200
    assert listed.json() == [
        {
            "document_id": document_id,
            "title": "Reading notes",
            "context": "",
            "folder_id": None,
            "tags": [],
            "created_at": document["created_at"],
            "updated_at": document["updated_at"],
        }
    ]

    fetched = client.get(f"/v1/documents/{document_id}")
    assert fetched.status_code == 200
    assert fetched.json() == document

    patched = client.patch(
        f"/v1/documents/{document_id}",
        json={"title": "Renamed"},
    )
    assert patched.status_code == 200, patched.text
    updated = patched.json()
    assert updated["title"] == "Renamed"
    assert updated["body"] == document["body"]

    deleted = client.delete(f"/v1/documents/{document_id}")
    assert deleted.status_code == 204
    assert client.get("/v1/documents").json() == []
    missing = client.get(f"/v1/documents/{document_id}")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "document_not_found"
    assert client.delete(f"/v1/documents/{document_id}").status_code == 404


def test_document_validation_and_unknown_id(client: TestClient) -> None:
    too_long = client.post(
        "/v1/documents",
        json={"title": "x" * 201, "body": ""},
    )
    assert too_long.status_code == 422
    assert too_long.json()["error"]["code"] == "validation_error"

    unknown = client.get(f"/v1/documents/{uuid4()}")
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == "document_not_found"


def test_document_metadata_and_tags(client: TestClient) -> None:
    created = client.post(
        "/v1/documents",
        json={
            "title": "Cardio notes",
            "body": "body",
            "context": "Before the rotation",
            "summary": "**Three** key points",
            "comments": "Read with the cardiology lecture.",
            "source": "https://example.com/cardio",
            "tags": ["Cardio", "uworld::Step1", "  cardio "],
        },
    )
    assert created.status_code == 201, created.text
    document = created.json()
    document_id = document["document_id"]
    assert document["context"] == "Before the rotation"
    assert document["summary"] == "**Three** key points"
    assert document["comments"] == "Read with the cardiology lecture."
    assert document["source"] == "https://example.com/cardio"
    assert document["tags"] == ["cardio", "uworld::step1"]

    summary = client.get("/v1/documents").json()[0]
    assert summary["context"] == "Before the rotation"
    assert summary["tags"] == ["cardio", "uworld::step1"]
    assert "comments" not in summary

    patched = client.patch(
        f"/v1/documents/{document_id}",
        json={"summary": "", "tags": ["Renal"]},
    )
    assert patched.status_code == 200, patched.text
    updated = patched.json()
    assert updated["summary"] == ""
    assert updated["tags"] == ["renal"]
    assert updated["context"] == "Before the rotation"
    assert updated["comments"] == "Read with the cardiology lecture."

    commented = client.patch(
        f"/v1/documents/{document_id}",
        json={"comments": "**Comment** on the murmur ladder"},
    )
    assert commented.status_code == 200, commented.text
    assert commented.json()["comments"] == "**Comment** on the murmur ladder"
    assert commented.json()["summary"] == ""

    too_long_tag = client.patch(
        f"/v1/documents/{document_id}",
        json={"tags": ["x" * 513]},
    )
    assert too_long_tag.status_code == 422
    assert too_long_tag.json()["error"]["code"] == "validation_error"

    too_many_tags = client.patch(
        f"/v1/documents/{document_id}",
        json={"tags": [f"tag-{index}" for index in range(101)]},
    )
    assert too_many_tags.status_code == 422

    too_long_context = client.patch(
        f"/v1/documents/{document_id}",
        json={"context": "x" * 2001},
    )
    assert too_long_context.status_code == 422

    too_long_comments = client.patch(
        f"/v1/documents/{document_id}",
        json={"comments": "x" * 50_001},
    )
    assert too_long_comments.status_code == 422
    assert too_long_comments.json()["error"]["code"] == "validation_error"


def test_documents_are_scoped_to_the_authenticated_user(
    database_url: str,
) -> None:
    client, alice_headers, bob_headers = _bearer_users(database_url)
    created = client.post(
        "/v1/documents",
        json={"title": "Alice only", "body": "private"},
        headers=alice_headers,
    )
    assert created.status_code == 201, created.text
    document_id = created.json()["document_id"]

    assert len(client.get("/v1/documents", headers=alice_headers).json()) == 1
    assert client.get("/v1/documents", headers=bob_headers).json() == []
    for response in (
        client.get(f"/v1/documents/{document_id}", headers=bob_headers),
        client.patch(
            f"/v1/documents/{document_id}",
            json={"title": "Taken"},
            headers=bob_headers,
        ),
        client.delete(f"/v1/documents/{document_id}", headers=bob_headers),
    ):
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "document_not_found"
