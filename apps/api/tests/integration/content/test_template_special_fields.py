"""Anki special fields, FrontSide, hint, and type filters render end to end."""

from __future__ import annotations

from collections.abc import Mapping
from uuid import UUID

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import CardId, UserId

from fsrs_cards_api.modules.content.service import ContentService


def _template_payload(
    template: dict, question: str, answer: str
) -> dict:
    return {
        "name": template["name"],
        "original_key": template["key"],
        "question": question,
        "answer": answer,
        "requires_field": None,
        "answer_mode": None,
        "css": "",
    }


def _segments_text(segments: list[Mapping[str, object]]) -> str:
    return "".join(
        str(segment.get("text") or "")
        for segment in segments
        if segment.get("kind") == "text"
    )


def test_special_fields_front_side_hint_and_type(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    clone = client.post(
        "/v1/note-types",
        json={"name": "Special tokens", "clone_from": "basic"},
    ).json()
    template = clone["templates"][0]
    question = (
        "{{front}}|{{Tags}}|{{Type}}|{{Deck}}|{{Subdeck}}|"
        "{{Card}}|{{CardFlag}}|{{CardID}}"
    )
    answer = "{{FrontSide}}<hr>{{back}} {{hint:back}} {{type:front}}"
    updated = client.put(
        f"/v1/note-types/{clone['note_type_id']}/templates",
        json={
            "templates": [
                _template_payload(template, question, answer),
            ]
        },
    )
    assert updated.status_code == 200, updated.text

    note = client.post(
        "/v1/notes",
        json={
            "note_type": clone["key"],
            "deck_id": deck["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
            "tags": ["alpha", "beta"],
        },
    )
    assert note.status_code == 201, note.text
    card_id = note.json()["cards"][0]["card_id"]

    rendered = content.card_contents(user, (CardId(UUID(card_id)),))[CardId(UUID(card_id))]
    kinds = {segment.kind for segment in rendered.answer_segments}
    assert "hint" in kinds
    assert "type" in kinds
    front_text = _segments_text(
        [
            {"kind": segment.kind, "text": segment.text}
            for segment in rendered.front_segments
        ]
    )
    assert "|alpha beta|" in front_text
    assert "|Special tokens|" in front_text
    assert f"|{deck['name']}|" in front_text
    assert "|Forward|" in front_text
    assert "|flag0|" in front_text
    assert front_text.endswith(f"|{card_id}")
    # FrontSide carries the rendered question and the Answer back follows it.
    assert rendered.answer.startswith(front_text)
    assert "Answer" in rendered.answer

    flagged = client.put(f"/v1/cards/{card_id}/flag", json={"flag": 2})
    assert flagged.status_code == 200, flagged.text
    refreshed = content.card_contents(user, (CardId(UUID(card_id)),))[CardId(UUID(card_id))]
    refreshed_front = _segments_text(
        [
            {"kind": segment.kind, "text": segment.text}
            for segment in refreshed.front_segments
        ]
    )
    assert "|flag2|" in refreshed_front


def test_tag_filter_extracts_prefixed_tags(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    clone = client.post(
        "/v1/note-types",
        json={"name": "Tag values", "clone_from": "basic"},
    ).json()
    template = clone["templates"][0]
    answer = (
        "{{tag:course::subject}}|{{tag:course::system}}|"
        "{{tag:course::topic}}|{{tag:course::missing}}"
    )
    updated = client.put(
        f"/v1/note-types/{clone['note_type_id']}/templates",
        json={
            "templates": [
                _template_payload(template, template["render"]["question"], answer),
            ]
        },
    )
    assert updated.status_code == 200, updated.text

    note = client.post(
        "/v1/notes",
        json={
            "note_type": clone["key"],
            "deck_id": deck["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
            "tags": [
                "course::subject::pharmacology",
                "course::system::cardiovascular-system",
                "course::topic::malignant-hypertension",
            ],
        },
    )
    assert note.status_code == 201, note.text
    card_id = CardId(UUID(note.json()["cards"][0]["card_id"]))
    rendered = content.card_contents(user, (card_id,))[card_id]
    assert rendered.answer == (
        "Pharmacology|Cardiovascular system|Malignant hypertension|"
    )

    refused = client.put(
        f"/v1/note-types/{clone['note_type_id']}/templates",
        json={
            "templates": [
                _template_payload(template, template["render"]["question"], "{{tag:}}"),
            ]
        },
    )
    assert refused.status_code == 422, refused.text


def test_front_conditionals_gate_card_generation(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    clone = client.post(
        "/v1/note-types",
        json={"name": "Conditional", "clone_from": "basic"},
    ).json()
    template = clone["templates"][0]
    put = client.put(
        f"/v1/note-types/{clone['note_type_id']}/templates",
        json={
            "templates": [
                _template_payload(
                    template,
                    "{{#back}}{{front}}{{/back}}",
                    "{{back}}",
                )
            ]
        },
    )
    assert put.status_code == 200, put.text

    blocked = client.post(
        "/v1/notes",
        json={
            "note_type": clone["key"],
            "deck_id": deck["deck_id"],
            "fields": {"front": "Question", "back": ""},
        },
    )
    assert blocked.status_code == 422
    assert "does not generate any card" in blocked.text

    note = client.post(
        "/v1/notes",
        json={
            "note_type": clone["key"],
            "deck_id": deck["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
        },
    )
    assert note.status_code == 201, note.text
    assert len(note.json()["cards"]) == 1
    note_id = note.json()["note_id"]

    inverted = client.put(
        f"/v1/note-types/{clone['note_type_id']}/templates",
        json={
            "templates": [
                _template_payload(
                    template,
                    "{{^back}}{{front}}{{/back}}",
                    "{{back}}",
                )
            ]
        },
    )
    assert inverted.status_code == 200, inverted.text
    refreshed = client.get(f"/v1/notes/{note_id}")
    assert refreshed.status_code == 200, refreshed.text
    assert refreshed.json()["cards"] == []


def test_tag_conditionals_gate_card_generation(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    clone = client.post(
        "/v1/note-types",
        json={"name": "Tagged", "clone_from": "basic"},
    ).json()
    template = clone["templates"][0]
    put = client.put(
        f"/v1/note-types/{clone['note_type_id']}/templates",
        json={
            "templates": [
                _template_payload(
                    template,
                    "{{#Tags}}{{front}}{{/Tags}}",
                    "{{back}}",
                )
            ]
        },
    )
    assert put.status_code == 200, put.text

    untagged = client.post(
        "/v1/notes",
        json={
            "note_type": clone["key"],
            "deck_id": deck["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
        },
    )
    assert untagged.status_code == 422

    tagged = client.post(
        "/v1/notes",
        json={
            "note_type": clone["key"],
            "deck_id": deck["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
            "tags": ["alpha"],
        },
    )
    assert tagged.status_code == 201, tagged.text
    assert len(tagged.json()["cards"]) == 1


def test_unknown_template_tokens_are_rejected(client: TestClient) -> None:
    clone = client.post(
        "/v1/note-types",
        json={"name": "Reject unknown", "clone_from": "basic"},
    ).json()
    template = clone["templates"][0]
    response = client.put(
        f"/v1/note-types/{clone['note_type_id']}/templates",
        json={
            "templates": [
                _template_payload(
                    template,
                    "{{front}} {{tts en_US:front}}",
                    "{{back}}",
                )
            ]
        },
    )
    assert response.status_code == 422
    assert "not supported yet" in response.text
