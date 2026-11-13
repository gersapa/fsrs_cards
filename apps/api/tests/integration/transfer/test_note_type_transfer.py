"""Note type export/import round trips and the transfer API contract."""

from __future__ import annotations

import json
from typing import Any
from uuid import UUID

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.models import NoteTypeField
from fsrs_cards_api.modules.content.note_type_definition import (
    NoteTypeDefinition,
    NoteTypeTemplateDefinition,
)
from fsrs_cards_api.modules.content.service import ContentService


def _export(client: TestClient, note_type_id: object) -> dict[str, Any]:
    response = client.get(
        "/v1/export/note-type",
        params={"note_type_id": str(note_type_id)},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _inspect(client: TestClient, document: dict[str, Any]) -> dict[str, Any]:
    response = client.post(
        "/v1/import/note-type/inspect",
        json={"content": json.dumps(document)},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _import(
    client: TestClient,
    document: dict[str, Any],
    *,
    name: str | None = None,
) -> dict[str, Any]:
    body: dict[str, Any] = {"content": json.dumps(document)}
    if name is not None:
        body["name"] = name
    response = client.post("/v1/import/note-type", json=body)
    assert response.status_code == 201, response.text
    return response.json()


def _definition_with_option_values(
    document: dict[str, Any],
) -> dict[str, Any]:
    note_type = dict(document["note_type"])
    note_type.pop("name", None)
    return note_type


def _custom_definition(name: str = "Round trip") -> NoteTypeDefinition:
    return NoteTypeDefinition(
        name=name,
        fields=(
            NoteTypeField(
                "front",
                "text",
                True,
                0,
                description="Prompt",
                font_name="Inter",
                font_size=14,
                rtl=True,
            ),
            NoteTypeField("back", "text", False, 1),
            NoteTypeField(
                "extra",
                "text",
                False,
                2,
                collapsed=True,
                exclude_from_search=True,
            ),
        ),
        templates=(
            NoteTypeTemplateDefinition(
                "forward",
                "Forward",
                0,
                {
                    "kind": "basic",
                    "question": "{{front}}",
                    "answer": "{{back}}",
                    "css": ".card { color: red; }",
                },
            ),
            NoteTypeTemplateDefinition(
                "reverse",
                "Reverse",
                1,
                {
                    "kind": "basic",
                    "question": "{{back}}",
                    "answer": "{{front}}",
                    "requires_field": "extra",
                },
            ),
        ),
        latex_header="\\begin{document}",
        latex_footer="\\end{document}",
        latex_svg=True,
        sort_field_ordinal=1,
        quick_add=True,
    )


def test_export_resolves_effective_builtin_options_and_imports_as_custom(
    content: ContentService,
    user: UserId,
    client: TestClient,
) -> None:
    basic = content.get_note_type_by_key(user, "basic")
    content.rename_note_type(user, basic.id, "Basic renamed")
    content.update_note_type_options(
        user,
        basic.id,
        latex_header="HEADER",
        latex_footer="FOOTER",
        latex_svg=True,
        quick_add=True,
    )

    document = _export(client, basic.id)
    assert document["format"] == "fsrs-cards-note-type"
    assert document["format_version"] == 1
    assert document["source"]["kind"] == "builtin"
    assert document["note_type"]["name"] == "Basic renamed"
    assert document["note_type"]["latex_header"] == "HEADER"
    assert document["note_type"]["latex_svg"] is True
    assert document["note_type"]["quick_add"] is True
    assert "note_type_id" not in json.dumps(document)

    preview = _inspect(client, document)
    assert preview["can_import"] is True
    assert preview["source_kind"] == "builtin"
    assert preview["proposed_name"] == "Basic renamed (imported)"
    assert preview["field_count"] == len(document["note_type"]["fields"])

    created = _import(client, document)
    assert created["is_builtin"] is False
    assert created["name"] == "Basic renamed (imported)"
    assert created["note_count"] == 0
    assert created["latex_header"] == "HEADER"
    assert created["quick_add"] is True

    # The shared built-in is untouched.
    builtin = content.get_note_type_by_key(user, "basic")
    assert builtin.is_builtin
    assert builtin.name == "Basic renamed"
    assert content.get_note_type(user, basic.id).id == basic.id

    # The imported type is a full, independent copy.
    imported_document = _export(client, created["note_type_id"])
    assert (
        _definition_with_option_values(imported_document)
        == _definition_with_option_values(document)
    )


def test_custom_definition_round_trip_preserves_every_characteristic(
    content: ContentService,
    user: UserId,
    client: TestClient,
) -> None:
    source = content.create_note_type_from_definition(
        user, _custom_definition()
    )
    document = _export(client, source.id)

    preview = _inspect(client, document)
    assert preview["can_import"] is True
    assert preview["kind"] == "basic"
    assert preview["field_count"] == 3
    assert preview["template_count"] == 2
    assert preview["options"]["sort_field_name"] == "back"
    assert preview["options"]["latex_svg"] is True

    created = _import(client, document)
    imported = content.get_note_type(user, UUID(created["note_type_id"]))
    imported_document = _export(client, imported.id)

    assert imported.user_id == user
    assert imported.id != source.id
    assert {template.id for template in imported.templates}.isdisjoint(
        {template.id for template in source.templates}
    )
    assert imported.key != source.key
    assert content.note_type_note_counts(user)[imported.id] == 0
    assert (
        _definition_with_option_values(imported_document)
        == _definition_with_option_values(document)
    )

    # The source type is untouched.
    assert content.get_note_type(user, source.id).fields == source.fields


def test_import_twice_suffixes_and_accepts_an_explicit_name(
    content: ContentService,
    user: UserId,
    client: TestClient,
) -> None:
    source = content.create_note_type_from_definition(
        user, _custom_definition("Twice")
    )
    document = _export(client, source.id)

    first = _import(client, document)
    second = _import(client, document)
    named = _import(client, document, name="Chosen")
    assert first["name"] == "Twice (imported)"
    assert second["name"] == "Twice (imported 2)"
    assert named["name"] == "Chosen"

    names = {entry.name for entry in content.list_note_types(user)}
    assert {"Twice (imported)", "Twice (imported 2)", "Chosen"} <= names


def test_multiple_choice_cloze_and_image_occlusion_round_trip(
    content: ContentService,
    user: UserId,
    client: TestClient,
) -> None:
    mc = NoteTypeDefinition(
        name="MC round trip",
        fields=(
            NoteTypeField("front", "text", True, 0),
            NoteTypeField("choice_1", "text", True, 1),
            NoteTypeField("choice_2", "text", True, 2),
            NoteTypeField("choice_3", "text", False, 3),
            NoteTypeField("choice_4", "text", False, 4),
            NoteTypeField("correct", "text", False, 5),
            NoteTypeField("explanation", "text", False, 6),
        ),
        templates=(
            NoteTypeTemplateDefinition(
                "mc",
                "Multiple Choice",
                0,
                {
                    "kind": "multiple_choice",
                    "question": "{{front}}\n{{choices}}",
                    "answer": (
                        "{{front}}\n{{choices}}\n"
                        "Correct: {{correct_answers}}\n{{explanation}}"
                    ),
                    "choice_fields": [
                        "choice_1",
                        "choice_2",
                        "choice_3",
                        "choice_4",
                    ],
                    "correct_field": "correct",
                    "css": ".mc { color: blue; }",
                },
            ),
        ),
        allows_multiple_correct=True,
    )
    cloze = NoteTypeDefinition(
        name="Cloze round trip",
        fields=(
            NoteTypeField("text", "text", True, 0),
            NoteTypeField("back_extra", "text", False, 1),
        ),
        templates=(
            NoteTypeTemplateDefinition(
                "cloze",
                "Cloze",
                0,
                {
                    "kind": "cloze",
                    "field": "text",
                    "extra_field": "back_extra",
                },
            ),
        ),
    )
    occlusion = NoteTypeDefinition(
        name="IO round trip",
        fields=(
            NoteTypeField("occlusion", "text", True, 0),
            NoteTypeField("image", "text", True, 1),
            NoteTypeField("header", "text", False, 2),
            NoteTypeField("back_extra", "text", False, 3),
            NoteTypeField("comments", "text", False, 4),
        ),
        templates=(
            NoteTypeTemplateDefinition(
                "occlusion",
                "Image Occlusion",
                0,
                {
                    "kind": "image_occlusion",
                    "field": "occlusion",
                    "image_field": "image",
                    "header_field": "header",
                    "extra_field": "back_extra",
                },
            ),
        ),
    )

    for definition in (mc, cloze, occlusion):
        source = content.create_note_type_from_definition(user, definition)
        document = _export(client, source.id)
        created = _import(client, document)
        imported_document = _export(client, created["note_type_id"])
        assert (
            _definition_with_option_values(imported_document)
            == _definition_with_option_values(document)
        )


def test_inspect_reports_semantic_errors_without_writing(
    content: ContentService,
    user: UserId,
    client: TestClient,
) -> None:
    before = {entry.id for entry in content.list_note_types(user)}
    document = {
        "format": "fsrs-cards-note-type",
        "format_version": 1,
        "note_type": {
            "name": "Broken MC",
            "fields": [
                {"name": "front", "required": True},
                {"name": "choice_1", "required": True},
                {"name": "choice_2", "required": True},
            ],
            "templates": [
                {
                    "key": "mc",
                    "name": "Multiple Choice",
                    "render": {
                        "kind": "multiple_choice",
                        "question": "{{front}}",
                        "answer": "{{choices}}",
                    },
                }
            ],
        },
    }
    preview = _inspect(client, document)
    assert preview["can_import"] is False
    assert preview["errors"]
    assert {entry.id for entry in content.list_note_types(user)} == before

    response = client.post(
        "/v1/import/note-type",
        json={"content": json.dumps(document)},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "import_validation_error"
    assert {entry.id for entry in content.list_note_types(user)} == before


def test_export_rejects_unknown_and_hidden_types(
    content: ContentService,
    user: UserId,
    client: TestClient,
) -> None:
    response = client.get(
        "/v1/export/note-type",
        params={"note_type_id": "00000000-0000-4000-8000-000000009999"},
    )
    assert response.status_code == 404

    cloze = content.get_note_type_by_key(user, "cloze")
    content.delete_note_type(user, cloze.id)
    hidden = client.get(
        "/v1/export/note-type",
        params={"note_type_id": str(cloze.id)},
    )
    assert hidden.status_code == 404
