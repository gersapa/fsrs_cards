"""HTTP contract for the independent document folder tree."""

from __future__ import annotations

from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient

from tests.integration.documents.test_documents_api import _bearer_users


def _create_folder(
    client: TestClient,
    name: str,
    parent_id: str | None = None,
    headers: dict[str, str] | None = None,
) -> dict[str, Any]:
    response = client.post(
        "/v1/document-folders",
        json={"name": name, "parent_id": parent_id},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def _create_document(
    client: TestClient,
    title: str,
    folder_id: str | None = None,
    headers: dict[str, str] | None = None,
) -> dict[str, Any]:
    response = client.post(
        "/v1/documents",
        json={"title": title, "folder_id": folder_id},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_folder_crud_and_nested_ordering(client: TestClient) -> None:
    step1 = _create_folder(client, "Step 1")
    cardio = _create_folder(client, "Cardiology", step1["folder_id"])
    renal = _create_folder(client, "Renal", step1["folder_id"])
    assert step1["parent_id"] is None
    assert step1["position"] == 0
    assert cardio["parent_id"] == step1["folder_id"]
    assert cardio["position"] == 0
    assert renal["position"] == 1

    listed = client.get("/v1/document-folders")
    assert listed.status_code == 200
    assert [folder["name"] for folder in listed.json()] == [
        "Step 1",
        "Cardiology",
        "Renal",
    ]

    renamed = client.patch(
        f"/v1/document-folders/{renal['folder_id']}",
        json={"name": "  Nephrology  "},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Nephrology"

    moved = client.patch(
        f"/v1/document-folders/{renal['folder_id']}",
        json={"parent_id": None, "position": 0},
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["parent_id"] is None
    assert moved.json()["position"] == 0
    root_names = [
        folder["name"]
        for folder in client.get("/v1/document-folders").json()
        if folder["parent_id"] is None
    ]
    assert root_names == ["Nephrology", "Step 1"]

    deleted = client.delete(f"/v1/document-folders/{cardio['folder_id']}")
    assert deleted.status_code == 204
    assert [
        folder["name"] for folder in client.get("/v1/document-folders").json()
    ] == ["Nephrology", "Step 1"]


def test_folder_validation_and_cycle_rejection(client: TestClient) -> None:
    empty = client.post("/v1/document-folders", json={"name": "   "})
    assert empty.status_code == 422
    assert empty.json()["error"]["code"] == "validation_error"

    too_long = client.post(
        "/v1/document-folders",
        json={"name": "x" * 201},
    )
    assert too_long.status_code == 422

    unknown_parent = client.post(
        "/v1/document-folders",
        json={"name": "Orphan", "parent_id": str(uuid4())},
    )
    assert unknown_parent.status_code == 404
    assert unknown_parent.json()["error"]["code"] == "document_folder_not_found"

    parent = _create_folder(client, "Step 1")
    child = _create_folder(client, "Cardiology", parent["folder_id"])

    self_parent = client.patch(
        f"/v1/document-folders/{parent['folder_id']}",
        json={"parent_id": parent["folder_id"]},
    )
    assert self_parent.status_code == 422
    assert self_parent.json()["error"]["code"] == "validation_error"

    descendant = client.patch(
        f"/v1/document-folders/{parent['folder_id']}",
        json={"parent_id": child["folder_id"]},
    )
    assert descendant.status_code == 422
    assert descendant.json()["error"]["code"] == "validation_error"

    missing = client.delete(f"/v1/document-folders/{uuid4()}")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "document_folder_not_found"


def test_document_assignment_move_and_unfile(client: TestClient) -> None:
    step1 = _create_folder(client, "Step 1")
    cardio = _create_folder(client, "Cardiology", step1["folder_id"])

    document = _create_document(client, "Heart notes", cardio["folder_id"])
    assert document["folder_id"] == cardio["folder_id"]

    summary = client.get("/v1/documents").json()[0]
    assert summary["folder_id"] == cardio["folder_id"]

    moved = client.patch(
        f"/v1/documents/{document['document_id']}",
        json={"folder_id": step1["folder_id"]},
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["folder_id"] == step1["folder_id"]

    # Omitting folder_id leaves the assignment unchanged.
    renamed = client.patch(
        f"/v1/documents/{document['document_id']}",
        json={"title": "Heart notes 2"},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["folder_id"] == step1["folder_id"]

    unfiled = client.patch(
        f"/v1/documents/{document['document_id']}",
        json={"folder_id": None},
    )
    assert unfiled.status_code == 200, unfiled.text
    assert unfiled.json()["folder_id"] is None

    unknown = client.patch(
        f"/v1/documents/{document['document_id']}",
        json={"folder_id": str(uuid4())},
    )
    assert unknown.status_code == 404
    assert unknown.json()["error"]["code"] == "document_folder_not_found"


def test_delete_folder_moves_contents_to_parent(client: TestClient) -> None:
    step1 = _create_folder(client, "Step 1")
    cardio = _create_folder(client, "Cardiology", step1["folder_id"])
    sub = _create_folder(client, "Arrhythmias", cardio["folder_id"])
    document = _create_document(client, "ECG notes", cardio["folder_id"])

    deleted = client.delete(f"/v1/document-folders/{cardio['folder_id']}")
    assert deleted.status_code == 204

    folders = {
        folder["folder_id"]: folder
        for folder in client.get("/v1/document-folders").json()
    }
    assert cardio["folder_id"] not in folders
    assert folders[sub["folder_id"]]["parent_id"] == step1["folder_id"]
    moved_document = client.get(
        f"/v1/documents/{document['document_id']}"
    ).json()
    assert moved_document["folder_id"] == step1["folder_id"]


def test_folders_are_scoped_to_the_authenticated_user(
    database_url: str,
) -> None:
    client, alice_headers, bob_headers = _bearer_users(database_url)
    alice_folder = _create_folder(
        client, "Alice folder", headers=alice_headers
    )
    alice_document = _create_document(
        client,
        "Alice doc",
        alice_folder["folder_id"],
        headers=alice_headers,
    )

    assert client.get("/v1/document-folders", headers=bob_headers).json() == []
    for response in (
        client.patch(
            f"/v1/document-folders/{alice_folder['folder_id']}",
            json={"name": "Taken"},
            headers=bob_headers,
        ),
        client.delete(
            f"/v1/document-folders/{alice_folder['folder_id']}",
            headers=bob_headers,
        ),
        client.post(
            "/v1/document-folders",
            json={
                "name": "Sneaky",
                "parent_id": alice_folder["folder_id"],
            },
            headers=bob_headers,
        ),
        client.patch(
            f"/v1/documents/{alice_document['document_id']}",
            json={"folder_id": alice_folder["folder_id"]},
            headers=bob_headers,
        ),
    ):
        assert response.status_code == 404
        assert response.json()["error"]["code"] in {
            "document_folder_not_found",
            "document_not_found",
        }
