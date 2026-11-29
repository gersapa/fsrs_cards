"""Note-type management: default types, cloning, renaming, options, deletion."""

from __future__ import annotations

from uuid import UUID, uuid4

from fastapi.testclient import TestClient
from fsrs_core.kernel.ids import UserId

from fsrs_cards_api.modules.content.service import ContentService

DEFAULT_KEYS = {
    "basic",
    "basic_optional_reversed",
    "basic_reversed",
    "basic_type_in_answer",
    "basic_user_ai_note",
    "cloze",
    "image_occlusion",
    "multiple_choice",
    "uworld_qbank",
    "uworld_tests",
}


def _by_key(client: TestClient) -> dict[str, dict]:
    response = client.get("/v1/note-types")
    assert response.status_code == 200
    return {item["key"]: item for item in response.json()}


def test_default_note_types_carry_fields_options_and_counts(client: TestClient) -> None:
    types = _by_key(client)
    assert set(types) == DEFAULT_KEYS
    for note_type in types.values():
        assert note_type["is_builtin"] is True
        assert note_type["note_count"] == 0
        assert note_type["latex_header"].startswith("\\documentclass")
        assert note_type["latex_footer"] == "\\end{document}"
        assert note_type["latex_svg"] is False
    assert types["basic"]["quick_add"] is True
    assert types["cloze"]["quick_add"] is True
    assert all(
        types[key]["quick_add"] is False
        for key in DEFAULT_KEYS - {"basic", "cloze"}
    )
    assert [field["name"] for field in types["basic_optional_reversed"]["fields"]] == [
        "front",
        "back",
        "source",
        "add_reverse",
    ]
    assert len(types["basic_reversed"]["templates"]) == 2
    uworld = types["uworld_qbank"]
    assert len(uworld["fields"]) == 21
    assert len(uworld["templates"]) == 1
    assert uworld["templates"][0]["render"]["kind"] == "multiple_choice"
    assert "{{tag:uworld::subject}}" in uworld["templates"][0]["render"]["answer"]


def test_custom_note_type_clones_a_builtin_and_authors_notes(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/note-types",
        json={"name": "Vocabulary", "clone_from": "basic"},
    )
    assert created.status_code == 201, created.text
    clone = created.json()
    assert clone["is_builtin"] is False
    assert clone["name"] == "Vocabulary"
    assert clone["key"] != "basic"
    assert clone["quick_add"] is False
    assert [field["name"] for field in clone["fields"]] == [
        "front",
        "back",
        "source",
    ]

    marked = client.put(
        f"/v1/note-types/{clone['note_type_id']}/options",
        json={
            "latex_header": clone["latex_header"],
            "latex_footer": clone["latex_footer"],
            "latex_svg": False,
            "quick_add": True,
        },
    )
    assert marked.status_code == 200, marked.text
    assert marked.json()["quick_add"] is True
    assert next(
        item for item in client.get("/v1/note-types").json()
        if item["key"] == clone["key"]
    )["quick_add"] is True

    duplicate = client.post(
        "/v1/note-types",
        json={"name": "vocabulary", "clone_from": "basic"},
    )
    assert duplicate.status_code == 409

    note = client.post(
        "/v1/notes",
        json={
            "note_type": clone["key"],
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
        },
    )
    assert note.status_code == 201, note.text
    assert len(note.json()["cards"]) == 1

    listed = _by_key(client)
    assert listed[clone["key"]]["note_count"] == 1

    in_use = client.delete(f"/v1/note-types/{clone['note_type_id']}")
    assert in_use.status_code == 409

    # A soft-deleted note no longer blocks removal, but its history still
    # references the row, so the type is hidden instead of hard-deleted.
    client.delete(f"/v1/notes/{note.json()['note_id']}")
    assert _by_key(client)[clone["key"]]["note_count"] == 0
    removed_with_history = client.delete(f"/v1/note-types/{clone['note_type_id']}")
    assert removed_with_history.status_code == 204
    assert clone["key"] not in _by_key(client)
    # The row remains for the soft-deleted note and its review history.
    assert UUID(clone["note_type_id"]) in {
        note_type.id
        for note_type in content.list_note_types(user, include_hidden=True)
    }

    spare = client.post(
        "/v1/note-types",
        json={"name": "Spare", "clone_from": "basic"},
    ).json()
    removed = client.delete(f"/v1/note-types/{spare['note_type_id']}")
    assert removed.status_code == 204
    assert spare["key"] not in _by_key(client)


def test_deleting_a_type_after_moving_its_notes_hides_it(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    source = client.post(
        "/v1/note-types",
        json={"name": "Move source", "clone_from": "basic"},
    ).json()
    target = client.post(
        "/v1/note-types",
        json={"name": "Move target", "clone_from": "basic"},
    ).json()
    note = client.post(
        "/v1/notes",
        json={
            "note_type": source["key"],
            "deck_id": deck["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
        },
    )
    assert note.status_code == 201, note.text

    moved = client.patch(
        f"/v1/notes/{note.json()['note_id']}",
        json={"note_type": target["key"]},
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["note_type"] == target["key"]

    # Moving the note does not hide or remove the source type; it stays
    # available with 0 notes until the user explicitly deletes it.
    after_move = _by_key(client)
    assert source["key"] in after_move
    assert after_move[source["key"]]["note_count"] == 0

    # The conversion rebinds the note's card to the target type, so the source
    # type keeps neither notes nor card definitions. Deleting it removes it
    # outright instead of leaving a hidden row behind.
    deleted = client.delete(f"/v1/note-types/{source['note_type_id']}")
    assert deleted.status_code == 204, deleted.text
    assert source["key"] not in _by_key(client)
    assert UUID(source["note_type_id"]) not in {
        note_type.id
        for note_type in content.list_note_types(user, include_hidden=True)
    }
    assert _by_key(client)[target["key"]]["note_count"] == 1


def test_builtin_note_types_can_be_renamed_and_hidden(client: TestClient) -> None:
    types = _by_key(client)
    basic = types["basic"]

    renamed = client.patch(
        f"/v1/note-types/{basic['note_type_id']}",
        json={"name": "Everyday"},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Everyday"
    assert renamed.json()["key"] == "basic"
    assert _by_key(client)["basic"]["name"] == "Everyday"

    hidden = client.delete(f"/v1/note-types/{basic['note_type_id']}")
    assert hidden.status_code == 204
    assert "basic" not in _by_key(client)


def test_note_type_options_are_per_user(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    types = _by_key(client)
    cloze = types["cloze"]
    updated = client.put(
        f"/v1/note-types/{cloze['note_type_id']}/options",
        json={
            "latex_header": "\\begin{document}",
            "latex_footer": "\\end{document}",
            "latex_svg": True,
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["latex_svg"] is True
    assert updated.json()["latex_header"] == "\\begin{document}"
    assert updated.json()["quick_add"] is True

    other = UserId(uuid4())
    other_types = {
        note_type.key: note_type for note_type in content.list_note_types(other)
    }
    assert other_types["cloze"].latex_header.startswith("\\documentclass")
    assert other_types["cloze"].latex_svg is False


def test_quick_add_is_per_user_and_any_type_can_be_marked(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    types = _by_key(client)
    basic = types["basic"]

    unmarked = client.put(
        f"/v1/note-types/{basic['note_type_id']}/options",
        json={
            "latex_header": basic["latex_header"],
            "latex_footer": basic["latex_footer"],
            "latex_svg": False,
            "quick_add": False,
        },
    )
    assert unmarked.status_code == 200, unmarked.text
    assert unmarked.json()["quick_add"] is False
    assert _by_key(client)["basic"]["quick_add"] is False

    other = UserId(uuid4())
    other_types = {
        note_type.key: note_type for note_type in content.list_note_types(other)
    }
    assert other_types["basic"].quick_add is True

    # Any note type may be marked; Fast Add filters what it cannot author.
    multiple_choice = types["multiple_choice"]
    marked = client.put(
        f"/v1/note-types/{multiple_choice['note_type_id']}/options",
        json={
            "latex_header": multiple_choice["latex_header"],
            "latex_footer": multiple_choice["latex_footer"],
            "latex_svg": False,
            "quick_add": True,
        },
    )
    assert marked.status_code == 200, marked.text
    assert marked.json()["quick_add"] is True


def test_optional_reverse_and_typed_answer_note_types(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    deck = client.get("/v1/decks").json()[0]

    forward_only = client.post(
        "/v1/notes",
        json={
            "note_type": "basic_optional_reversed",
            "deck_id": deck["deck_id"],
            "fields": {"front": "day", "back": "día"},
        },
    )
    assert forward_only.status_code == 201, forward_only.text
    assert len(forward_only.json()["cards"]) == 1

    both = client.post(
        "/v1/notes",
        json={
            "note_type": "basic_optional_reversed",
            "deck_id": deck["deck_id"],
            "fields": {"front": "night", "back": "noche", "add_reverse": "yes"},
        },
    )
    assert both.status_code == 201, both.text
    assert {card["template"] for card in both.json()["cards"]} == {
        "basic_forward",
        "basic_reverse",
    }

    typed = client.post(
        "/v1/notes",
        json={
            "note_type": "basic_type_in_answer",
            "deck_id": deck["deck_id"],
            "fields": {
                "front": "Capital of France?",
                "back": "Paris",
                "source": "Atlas",
            },
        },
    )
    assert typed.status_code == 201, typed.text
    card_id = typed.json()["cards"][0]["card_id"]
    rendered = content.card_contents(user, (UUID(card_id),))[UUID(card_id)]
    assert rendered.question == "Capital of France?"
    assert rendered.answer == "Capital of France?\n\n<hr id=answer>\n\nParis\n\nAtlas"
    assert rendered.typed_answer == "Paris"
    assert rendered.answer_only == "Paris"
    assert rendered.answer_mode == "typed"
    assert rendered.kind == "basic"


def _field(
    name: str,
    original_name: str | None = None,
    **overrides: object,
) -> dict:
    payload = {
        "name": name,
        "original_name": original_name,
        "description": None,
        "font_name": None,
        "font_size": None,
        "html_editor": False,
        "rtl": False,
        "collapsed": False,
        "exclude_from_search": False,
    }
    payload.update(overrides)
    return payload


def test_editing_a_builtin_materializes_it_and_rewrites_notes_and_templates(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
        },
    ).json()
    basic = _by_key(client)["basic"]

    response = client.put(
        f"/v1/note-types/{basic['note_type_id']}/fields",
        json={
            "fields": [
                _field("front", "front", description="Prompt", font_size=16),
                _field("back", "back"),
                _field("extra"),
            ],
            "sort_field_index": 1,
        },
    )
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["is_builtin"] is False
    assert updated["key"] != "basic"
    assert updated["name"] == "Basic"
    assert updated["quick_add"] is True
    assert [field["name"] for field in updated["fields"]] == [
        "front",
        "back",
        "extra",
    ]
    assert updated["fields"][0]["description"] == "Prompt"
    assert updated["fields"][0]["font_size"] == 16
    assert [field["sort_field"] for field in updated["fields"]] == [
        False,
        True,
        False,
    ]

    # The shared built-in is hidden for this profile; the copy replaces it.
    types = _by_key(client)
    assert "basic" not in types
    assert types[updated["key"]]["note_count"] == 1

    refetched = client.get(f"/v1/notes/{note['note_id']}").json()
    assert refetched["note_type"] == updated["key"]
    assert refetched["fields"]["extra"] == ""
    assert len(refetched["cards"]) == 1

    # Rename front -> prompt: note values and the template follow.
    renamed = client.put(
        f"/v1/note-types/{updated['note_type_id']}/fields",
        json={
            "fields": [
                _field("prompt", "front"),
                _field("back", "back"),
                _field("extra", "extra"),
            ],
            "sort_field_index": 0,
        },
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["templates"][0]["render"]["question"] == "{{prompt}}"
    migrated = client.get(f"/v1/notes/{note['note_id']}").json()
    assert migrated["fields"] == {"prompt": "hola", "back": "hello", "extra": ""}

    # Deleting a field removes its value from notes and its tokens from templates.
    trimmed = client.put(
        f"/v1/note-types/{updated['note_type_id']}/fields",
        json={
            "fields": [_field("prompt", "prompt"), _field("back", "back")],
            "sort_field_index": 0,
        },
    )
    assert trimmed.status_code == 200, trimmed.text
    assert [field["name"] for field in trimmed.json()["fields"]] == [
        "prompt",
        "back",
    ]
    assert client.get(f"/v1/notes/{note['note_id']}").json()["fields"] == {
        "prompt": "hola",
        "back": "hello",
    }


def test_field_edit_validation(client: TestClient) -> None:
    basic = _by_key(client)["basic"]
    url = f"/v1/note-types/{basic['note_type_id']}/fields"

    duplicate = client.put(
        url,
        json={
            "fields": [_field("front", "front"), _field("Front", "back")],
            "sort_field_index": 0,
        },
    )
    assert duplicate.status_code == 422

    unknown = client.put(
        url,
        json={
            "fields": [_field("front", "nope"), _field("back", "back")],
            "sort_field_index": 0,
        },
    )
    assert unknown.status_code == 422


def test_cloze_field_can_be_renamed_but_not_deleted(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    cloze = _by_key(client)["cloze"]
    url = f"/v1/note-types/{cloze['note_type_id']}/fields"

    renamed = client.put(
        url,
        json={
            "fields": [_field("body", "text"), _field("extra")],
            "sort_field_index": 0,
        },
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["templates"][0]["render"]["field"] == "body"

    cannot_delete = client.put(
        f"/v1/note-types/{renamed.json()['note_type_id']}/fields",
        json={"fields": [_field("extra", "extra")], "sort_field_index": 0},
    )
    assert cannot_delete.status_code == 422

    created = client.post(
        "/v1/notes",
        json={
            "note_type": renamed.json()["key"],
            "deck_id": deck["deck_id"],
            "fields": {"body": "The {{c1::heart}} pumps blood"},
        },
    )
    assert created.status_code == 201, created.text
    assert len(created.json()["cards"]) == 1


def test_card_types_can_be_added_renamed_reordered_and_removed(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
        },
    ).json()
    basic = _by_key(client)["basic"]
    url = f"/v1/note-types/{basic['note_type_id']}/templates"

    added = client.put(
        url,
        json={
            "templates": [
                {
                    "name": "Forward",
                    "original_key": "basic_forward",
                    "question": "{{front}}",
                    "answer": "{{back}}",
                },
                {
                    "name": "Reverse",
                    "question": "{{back}}",
                    "answer": "{{front}}",
                },
            ]
        },
    )
    assert added.status_code == 200, added.text
    note_type = added.json()
    assert note_type["is_builtin"] is False
    assert [template["name"] for template in note_type["templates"]] == [
        "Forward",
        "Reverse",
    ]
    reverse_key = note_type["templates"][1]["key"]
    assert reverse_key != "basic_forward"
    url = f"/v1/note-types/{note_type['note_type_id']}/templates"

    # Adding a card type creates its card for every existing note.
    cards = client.get(f"/v1/notes/{note['note_id']}").json()["cards"]
    assert len(cards) == 2
    reverse_card = next(
        card for card in cards if card["template"] == reverse_key
    )
    rendered = content.card_contents(user, (UUID(reverse_card["card_id"]),))[
        UUID(reverse_card["card_id"])
    ]
    assert rendered.question == "hello"
    assert rendered.answer == "hola"

    reordered = client.put(
        url,
        json={
            "templates": [
                {
                    "name": "Backward",
                    "original_key": reverse_key,
                    "question": "{{back}}",
                    "answer": "{{front}}",
                },
                {
                    "name": "Forward",
                    "original_key": "basic_forward",
                    "question": "{{front}}!",
                    "answer": "{{back}}",
                },
            ]
        },
    )
    assert reordered.status_code == 200, reordered.text
    ordered = reordered.json()["templates"]
    assert [template["name"] for template in ordered] == ["Backward", "Forward"]
    assert [template["ordinal"] for template in ordered] == [0, 1]
    forward_card = next(card for card in cards if card["template"] == "basic_forward")
    forward_rendered = content.card_contents(user, (UUID(forward_card["card_id"]),))[
        UUID(forward_card["card_id"])
    ]
    assert forward_rendered.question == "hola!"

    removed = client.put(
        url,
        json={
            "templates": [
                {
                    "name": "Forward",
                    "original_key": "basic_forward",
                    "question": "{{front}}!",
                    "answer": "{{back}}",
                }
            ]
        },
    )
    assert removed.status_code == 200, removed.text
    assert [template["name"] for template in removed.json()["templates"]] == [
        "Forward"
    ]
    remaining = client.get(f"/v1/notes/{note['note_id']}").json()
    assert len(remaining["cards"]) == 1
    assert remaining["cards"][0]["template"] == "basic_forward"


def test_readding_a_template_restores_its_card_scheduling(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
        },
    ).json()
    basic = _by_key(client)["basic"]
    url = f"/v1/note-types/{basic['note_type_id']}/templates"
    added = client.put(
        url,
        json={
            "templates": [
                {
                    "name": "Forward",
                    "original_key": "basic_forward",
                    "question": "{{front}}",
                    "answer": "{{back}}",
                },
                {
                    "name": "Reverse",
                    "question": "{{back}}",
                    "answer": "{{front}}",
                },
            ]
        },
    )
    assert added.status_code == 200, added.text
    note_type = added.json()
    reverse_key = note_type["templates"][1]["key"]
    url = f"/v1/note-types/{note_type['note_type_id']}/templates"
    reverse_card = next(
        card
        for card in client.get(f"/v1/notes/{note['note_id']}").json()["cards"]
        if card["template"] == reverse_key
    )
    card_id = reverse_card["card_id"]
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 7},
    )
    assert started.status_code == 201
    assert client.post(
        "/v1/reviews",
        json={
            "session_id": started.json()["session"]["session_id"],
            "card_id": card_id,
            "rating": 3,
            "review_log_id": str(uuid4()),
            "duration_ms": 1000,
        },
    ).status_code == 200
    before = next(
        card
        for card in client.get(f"/v1/notes/{note['note_id']}").json()["cards"]
        if card["template"] == reverse_key
    )

    removed = client.put(
        url,
        json={
            "templates": [
                {
                    "name": "Forward",
                    "original_key": "basic_forward",
                    "question": "{{front}}",
                    "answer": "{{back}}",
                }
            ]
        },
    )
    assert removed.status_code == 200, removed.text
    assert len(client.get(f"/v1/notes/{note['note_id']}").json()["cards"]) == 1

    readded = client.put(
        url,
        json={
            "templates": [
                {
                    "name": "Forward",
                    "original_key": "basic_forward",
                    "question": "{{front}}",
                    "answer": "{{back}}",
                },
                {
                    "name": "Reverse",
                    "question": "{{back}}",
                    "answer": "{{front}}",
                },
            ]
        },
    )
    assert readded.status_code == 200, readded.text
    new_reverse_key = readded.json()["templates"][1]["key"]
    after = next(
        card
        for card in client.get(f"/v1/notes/{note['note_id']}").json()["cards"]
        if card["template"] == new_reverse_key
    )
    assert after["card_id"] == card_id
    assert after["state"] == before["state"]
    assert after["due"] == before["due"]
    assert after["reps"] == before["reps"]
    assert after["stability"] == before["stability"]
    assert after["difficulty"] == before["difficulty"]


def test_card_type_validation_and_typed_answers(
    client: TestClient,
    content: ContentService,
    user: UserId,
) -> None:
    basic = _by_key(client)["basic"]
    url = f"/v1/note-types/{basic['note_type_id']}/templates"

    unknown_field = client.put(
        url,
        json={
            "templates": [
                {
                    "name": "Forward",
                    "original_key": "basic_forward",
                    "question": "{{mystery}}",
                    "answer": "{{back}}",
                }
            ]
        },
    )
    assert unknown_field.status_code == 422

    cloze = _by_key(client)["cloze"]
    cloze_url = f"/v1/note-types/{cloze['note_type_id']}/templates"
    added_to_cloze = client.put(
        cloze_url,
        json={
            "templates": [
                {"name": "Cloze", "original_key": "cloze", "question": "x"},
                {"name": "Extra", "question": "{{text}}", "answer": ""},
            ]
        },
    )
    assert added_to_cloze.status_code == 422

    renamed_cloze = client.put(
        cloze_url,
        json={"templates": [{"name": "Deletions", "original_key": "cloze"}]},
    )
    assert renamed_cloze.status_code == 200, renamed_cloze.text
    assert renamed_cloze.json()["templates"][0]["name"] == "Deletions"

    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "typed?", "back": "yes"},
        },
    ).json()
    typed = client.put(
        url,
        json={
            "templates": [
                {
                    "name": "Forward",
                    "original_key": "basic_forward",
                    "question": "{{front}}",
                    "answer": "{{back}}",
                },
                {
                    "name": "Typed",
                    "question": "{{front}}",
                    "answer": "{{back}}",
                    "answer_mode": "typed",
                },
            ]
        },
    )
    assert typed.status_code == 200, typed.text
    typed_key = typed.json()["templates"][1]["key"]
    cards = client.get(f"/v1/notes/{note['note_id']}").json()["cards"]
    typed_card = next(card for card in cards if card["template"] == typed_key)
    rendered = content.card_contents(user, (UUID(typed_card["card_id"]),))[
        UUID(typed_card["card_id"])
    ]
    assert rendered.answer_mode == "typed"


def test_changing_a_note_type_maps_fields_and_rebuilds_cards(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
            "importance_tier": "a",
        },
    ).json()
    url = f"/v1/notes/{note['note_id']}"

    changed = client.patch(url, json={"note_type": "basic_reversed"})
    assert changed.status_code == 200, changed.text
    updated = changed.json()
    assert updated["note_type"] == "basic_reversed"
    assert updated["fields"] == {"front": "hola", "back": "hello", "source": ""}
    assert len(updated["cards"]) == 2
    assert {card["importance_tier"] for card in updated["cards"]} == {"a"}
    assert {card["importance_source"] for card in updated["cards"]} == {"note"}

    # Changing to Cloze without a deletion is refused and changes nothing.
    refused = client.patch(url, json={"note_type": "cloze"})
    assert refused.status_code == 422
    unchanged = client.get(url).json()
    assert unchanged["note_type"] == "basic_reversed"
    assert len(unchanged["cards"]) == 2

    # Changing to optional reversed maps add_reverse as empty: one card.
    optional = client.patch(url, json={"note_type": "basic_optional_reversed"})
    assert optional.status_code == 200, optional.text
    assert optional.json()["fields"] == {
        "front": "hola",
        "back": "hello",
        "source": "",
        "add_reverse": "",
    }
    assert len(optional.json()["cards"]) == 1

    unknown = client.patch(url, json={"note_type": "mystery_type"})
    assert unknown.status_code == 404


def test_changing_note_type_keeps_the_matched_card_scheduling(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
        },
    ).json()
    card_id = note["cards"][0]["card_id"]
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 7},
    )
    assert started.status_code == 201, started.text
    reviewed = client.post(
        "/v1/reviews",
        json={
            "session_id": started.json()["session"]["session_id"],
            "card_id": card_id,
            "rating": 3,
            "review_log_id": str(uuid4()),
            "duration_ms": 1000,
        },
    )
    assert reviewed.status_code == 200, reviewed.text
    before = client.get(f"/v1/notes/{note['note_id']}").json()["cards"][0]

    changed = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={"note_type": "basic_type_in_answer"},
    )
    assert changed.status_code == 200, changed.text
    after = changed.json()["cards"][0]
    # The target template has a different key, so the fallback pairing must
    # reuse the primary card instead of minting a new one.
    assert after["card_id"] == card_id
    assert after["template"] == "basic_type_answer"
    assert after["state"] == before["state"]
    assert after["due"] == before["due"]
    assert after["reps"] == before["reps"]
    assert after["stability"] == before["stability"]
    assert after["difficulty"] == before["difficulty"]


def test_adding_a_raw_template_keeps_the_forward_card(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
        },
    ).json()
    card_id = note["cards"][0]["card_id"]
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 7},
    )
    assert started.status_code == 201
    assert client.post(
        "/v1/reviews",
        json={
            "session_id": started.json()["session"]["session_id"],
            "card_id": card_id,
            "rating": 3,
            "review_log_id": str(uuid4()),
            "duration_ms": 1000,
        },
    ).status_code == 200
    before = client.get(f"/v1/notes/{note['note_id']}").json()["cards"][0]

    changed = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={"note_type": "basic_reversed"},
    )
    assert changed.status_code == 200, changed.text
    cards = changed.json()["cards"]
    assert len(cards) == 2
    forward = next(card for card in cards if card["card_id"] == card_id)
    assert forward["template"] == "basic_forward"
    assert forward["reps"] == before["reps"]
    reverse = next(card for card in cards if card["card_id"] != card_id)
    assert reverse["state"] == 0
    assert reverse["reps"] == 0


def test_round_trip_restores_a_dropped_card_scheduling(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic_reversed",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
        },
    ).json()
    reverse_id = note["cards"][1]["card_id"]
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 7},
    )
    assert started.status_code == 201
    assert client.post(
        "/v1/reviews",
        json={
            "session_id": started.json()["session"]["session_id"],
            "card_id": reverse_id,
            "rating": 3,
            "review_log_id": str(uuid4()),
            "duration_ms": 1000,
        },
    ).status_code == 200
    before = client.get(f"/v1/notes/{note['note_id']}").json()["cards"][1]

    dropped = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={"note_type": "basic"},
    )
    assert dropped.status_code == 200, dropped.text
    assert len(dropped.json()["cards"]) == 1

    restored = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={"note_type": "basic_reversed"},
    )
    assert restored.status_code == 200, restored.text
    after = next(
        card
        for card in restored.json()["cards"]
        if card["template"] == "basic_reverse"
    )
    assert after["card_id"] == reverse_id
    assert after["state"] == before["state"]
    assert after["due"] == before["due"]
    assert after["reps"] == before["reps"]
    assert after["stability"] == before["stability"]
    assert after["difficulty"] == before["difficulty"]


def test_cloze_deletion_round_trip_keeps_the_card_scheduling(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "cloze",
            "deck_id": deck["deck_id"],
            "fields": {"text": "{{c1::one}} {{c2::two}}"},
        },
    ).json()
    first_card = next(card for card in note["cards"] if card["ordinal"] == 1)
    card_id = first_card["card_id"]
    started = client.post(
        "/v1/sessions",
        json={"settings": {"randomization_mode": "off"}, "seed": 7},
    )
    assert started.status_code == 201
    assert client.post(
        "/v1/reviews",
        json={
            "session_id": started.json()["session"]["session_id"],
            "card_id": card_id,
            "rating": 3,
            "review_log_id": str(uuid4()),
            "duration_ms": 1000,
        },
    ).status_code == 200
    before = next(
        card
        for card in client.get(f"/v1/notes/{note['note_id']}").json()["cards"]
        if card["ordinal"] == 1
    )

    dropped = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={"fields": {"text": "{{c2::two}}"}},
    )
    assert dropped.status_code == 200, dropped.text
    assert [card["ordinal"] for card in dropped.json()["cards"]] == [2]

    restored = client.patch(
        f"/v1/notes/{note['note_id']}",
        json={"fields": {"text": "{{c1::one}} {{c2::two}}"}},
    )
    assert restored.status_code == 200, restored.text
    after = next(
        card for card in restored.json()["cards"] if card["ordinal"] == 1
    )
    assert after["card_id"] == card_id
    assert after["state"] == before["state"]
    assert after["due"] == before["due"]
    assert after["reps"] == before["reps"]
    assert after["stability"] == before["stability"]
    assert after["difficulty"] == before["difficulty"]


def test_changing_a_note_type_back_to_an_earlier_type(
    client: TestClient,
) -> None:
    """A soft-deleted binding must not block a return to a used type."""
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
            "importance_tier": "a",
        },
    ).json()
    url = f"/v1/notes/{note['note_id']}"

    forward = client.patch(url, json={"note_type": "basic_optional_reversed"})
    assert forward.status_code == 200, forward.text

    # The first binding for (note, basic template, ordinal 0) is soft-deleted
    # here; the new card must still be created instead of tripping the key.
    back = client.patch(url, json={"note_type": "basic"})
    assert back.status_code == 200, back.text
    assert back.json()["note_type"] == "basic"
    assert len(back.json()["cards"]) == 1

    again = client.patch(url, json={"note_type": "basic_optional_reversed"})
    assert again.status_code == 200, again.text
    assert len(again.json()["cards"]) == 1


def test_changing_note_type_maps_fields_by_position_not_name(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    left = client.post(
        "/v1/note-types",
        json={"name": "Left", "clone_from": "basic"},
    ).json()
    renamed = client.put(
        f"/v1/note-types/{left['note_type_id']}/fields",
        json={
            "fields": [_field("alpha", "front"), _field("beta", "back")],
            "sort_field_index": 0,
        },
    )
    assert renamed.status_code == 200, renamed.text
    left_key = renamed.json()["key"]
    right = client.post(
        "/v1/note-types",
        json={"name": "Right", "clone_from": "basic"},
    ).json()

    note = client.post(
        "/v1/notes",
        json={
            "note_type": left_key,
            "deck_id": deck["deck_id"],
            "fields": {"alpha": "First", "beta": "Second"},
        },
    )
    assert note.status_code == 201, note.text

    changed = client.patch(
        f"/v1/notes/{note.json()['note_id']}",
        json={"note_type": right["key"]},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["fields"] == {
        "front": "First",
        "back": "Second",
        "source": "",
    }


def test_multiple_answer_flag_is_limited_to_multiple_choice(client: TestClient) -> None:
    mc = _by_key(client)["multiple_choice"]
    enabled = client.put(
        f"/v1/note-types/{mc['note_type_id']}/options",
        json={"allows_multiple_correct": True},
    )
    assert enabled.status_code == 200, enabled.text
    assert enabled.json()["allows_multiple_correct"] is True

    basic = client.post(
        "/v1/note-types",
        json={"name": "Single answer", "clone_from": "basic"},
    ).json()
    refused = client.put(
        f"/v1/note-types/{basic['note_type_id']}/options",
        json={"allows_multiple_correct": True},
    )
    assert refused.status_code == 422


def test_multiple_choice_notes_cannot_leave_the_multiple_choice_family(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    mc = client.post(
        "/v1/notes",
        json={
            "note_type": "multiple_choice",
            "deck_id": deck["deck_id"],
            "fields": {
                "front": "Pick one",
                "choice_1": "A",
                "choice_2": "B",
                "correct": "a",
            },
        },
    ).json()
    refused = client.patch(
        f"/v1/notes/{mc['note_id']}",
        json={"note_type": "basic"},
    )
    assert refused.status_code == 422
    assert "Multiple Choice" in refused.json()["error"]["message"]

    basic = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
        },
    ).json()
    changed = client.patch(
        f"/v1/notes/{basic['note_id']}",
        json={
            "note_type": "multiple_choice",
            "fields": {
                "front": "Question",
                "choice_1": "A",
                "choice_2": "B",
                "correct": "a",
            },
        },
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["fields"]["front"] == "Question"
    assert [option["text"] for option in changed.json()["options"]] == ["A", "B"]


def test_swapping_two_field_names_keeps_both_values(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
        },
    ).json()
    basic = _by_key(client)["basic"]

    swapped = client.put(
        f"/v1/note-types/{basic['note_type_id']}/fields",
        json={
            "fields": [
                _field("back", "front"),
                _field("front", "back"),
            ],
            "sort_field_index": 0,
        },
    )
    assert swapped.status_code == 200, swapped.text
    assert [field["name"] for field in swapped.json()["fields"]] == [
        "back",
        "front",
    ]
    # A swap must not overwrite either value: each name keeps its own text.
    assert client.get(f"/v1/notes/{note['note_id']}").json()["fields"] == {
        "back": "hola",
        "front": "hello",
    }


def test_long_note_type_names_still_produce_usable_keys(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]
    created = client.post(
        "/v1/note-types",
        json={"name": "x" * 60, "clone_from": "basic"},
    )
    assert created.status_code == 201, created.text
    key = created.json()["key"]
    assert len(key) <= 40
    note = client.post(
        "/v1/notes",
        json={
            "note_type": key,
            "deck_id": deck["deck_id"],
            "fields": {"front": "a", "back": "b"},
        },
    )
    assert note.status_code == 201, note.text


def test_added_card_type_inherits_the_notes_importance_and_retention(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    note = client.post(
        "/v1/notes",
        json={
            "note_type": "basic",
            "deck_id": deck["deck_id"],
            "fields": {"front": "hola", "back": "hello"},
            "importance_tier": "b",
            "retention_override": 0.85,
        },
    ).json()
    basic = _by_key(client)["basic"]

    added = client.put(
        f"/v1/note-types/{basic['note_type_id']}/templates",
        json={
            "templates": [
                {
                    "name": "Forward",
                    "original_key": "basic_forward",
                    "question": "{{front}}",
                    "answer": "{{back}}",
                },
                {
                    "name": "Reverse",
                    "question": "{{back}}",
                    "answer": "{{front}}",
                },
            ]
        },
    )
    assert added.status_code == 200, added.text

    cards = client.get(f"/v1/notes/{note['note_id']}").json()["cards"]
    assert len(cards) == 2
    assert {card["importance_tier"] for card in cards} == {"b"}
    assert {card["retention_override"] for card in cards} == {0.85}


def test_multiple_choice_templates_accept_virtual_tokens(
    client: TestClient,
) -> None:
    types = _by_key(client)
    basic = types["basic"]
    mc = types["multiple_choice"]
    url = f"/v1/note-types/{mc['note_type_id']}/templates"
    base = {
        "name": "Multiple Choice",
        "original_key": mc["templates"][0]["key"],
    }
    saved = client.put(
        url,
        json={
            "templates": [
                {
                    **base,
                    "question": "{{front}}\n{{choices}}",
                    "answer": "{{front}}\n{{choices}}\n{{correct_answers}}",
                }
            ]
        },
    )
    assert saved.status_code == 200, saved.text
    note_type = saved.json()
    render = note_type["templates"][0]["render"]
    assert render["choice_fields"] == [f"choice_{index}" for index in range(1, 7)]
    assert render["correct_field"] == "correct"
    assert "choices" not in {field["name"] for field in note_type["fields"]}
    materialized_url = f"/v1/note-types/{note_type['note_type_id']}/templates"

    free_recall = client.put(
        materialized_url,
        json={
            "templates": [
                {
                    **base,
                    "question": "{{front}}",
                    "answer": "{{front}}\n{{choices}}\n{{correct_answers}}",
                }
            ]
        },
    )
    assert free_recall.status_code == 200, free_recall.text

    front_correct = client.put(
        materialized_url,
        json={
            "templates": [
                {
                    **base,
                    "question": "{{front}}\n{{correct_answers}}",
                    "answer": "",
                }
            ]
        },
    )
    assert front_correct.status_code == 422

    duplicate = client.put(
        materialized_url,
        json={
            "templates": [
                {
                    **base,
                    "question": "{{front}}\n{{choices}}\n{{choices}}",
                    "answer": "",
                }
            ]
        },
    )
    assert duplicate.status_code == 422

    basic_url = f"/v1/note-types/{basic['note_type_id']}/templates"
    on_basic = client.put(
        basic_url,
        json={
            "templates": [
                {
                    "name": "Forward",
                    "original_key": basic["templates"][0]["key"],
                    "question": "{{front}}",
                    "answer": "{{choices}}",
                }
            ]
        },
    )
    assert on_basic.status_code == 422


def test_free_recall_multiple_choice_renders_an_answer_key(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    mc = _by_key(client)["multiple_choice"]
    url = f"/v1/note-types/{mc['note_type_id']}/templates"
    base = {
        "name": "Multiple Choice",
        "original_key": mc["templates"][0]["key"],
    }
    saved = client.put(
        url,
        json={
            "templates": [
                {
                    **base,
                    "question": "{{front}}",
                    "answer": (
                        "{{front}}\n{{choices}}\n"
                        "Correct answer(s): {{correct_answers}}\n"
                        "{{explanation}}"
                    ),
                }
            ]
        },
    )
    assert saved.status_code == 200, saved.text
    note_type = saved.json()

    note = client.post(
        "/v1/notes",
        json={
            "note_type": note_type["key"],
            "deck_id": deck["deck_id"],
            "fields": {
                "front": "Which is prime?",
                "choice_1": "2",
                "choice_2": "4",
                "choice_3": "6",
                "correct": "a",
                "explanation": "Two is the only even prime.",
            },
        },
    )
    assert note.status_code == 201, note.text
    card_id = note.json()["cards"][0]["card_id"]

    stream = client.get("/v1/review/queue")
    assert stream.status_code == 200, stream.text
    item = next(
        entry for entry in stream.json()["items"] if entry["card_id"] == card_id
    )
    content = item["content"]
    assert [segment["kind"] for segment in content["front_segments"]] == ["text"]
    assert [segment["kind"] for segment in content["answer_segments"]] == ["text"]
    key_text = content["answer_segments"][0]["text"]
    assert key_text.startswith("Which is prime?")
    assert "Correct answer(s): \na) 2" in key_text
    assert key_text.endswith("Two is the only even prime.")
    assert all(
        option["is_correct"] is None for option in content["options"]
    )


def _defaults(client: TestClient) -> dict[str, dict]:
    response = client.get("/v1/note-types/defaults")
    assert response.status_code == 200, response.text
    return {item["key"]: item for item in response.json()}


def test_default_note_types_report_hidden_and_modified(client: TestClient) -> None:
    defaults = _defaults(client)
    assert set(defaults) == DEFAULT_KEYS
    for item in defaults.values():
        assert item["hidden"] is False
        assert item["modified"] is False
        assert item["current_name"] == item["name"]
        assert item["note_count"] == 0

    basic = defaults["basic"]
    renamed = client.patch(
        f"/v1/note-types/{basic['note_type_id']}",
        json={"name": "Everyday"},
    )
    assert renamed.status_code == 200, renamed.text
    modified = _defaults(client)["basic"]
    assert modified["modified"] is True
    assert modified["current_name"] == "Everyday"

    hidden = client.delete(f"/v1/note-types/{basic['note_type_id']}")
    assert hidden.status_code == 204
    removed = _defaults(client)["basic"]
    assert removed["hidden"] is True
    assert removed["modified"] is True


def test_restore_resets_a_hidden_or_modified_default(client: TestClient) -> None:
    basic = _by_key(client)["basic"]
    renamed = client.patch(
        f"/v1/note-types/{basic['note_type_id']}",
        json={"name": "Everyday"},
    )
    assert renamed.status_code == 200, renamed.text
    options = client.put(
        f"/v1/note-types/{basic['note_type_id']}/options",
        json={
            "latex_header": "\\documentclass{custom}",
            "latex_footer": "\\end{document}",
            "latex_svg": True,
            "quick_add": False,
        },
    )
    assert options.status_code == 200, options.text
    assert options.json()["quick_add"] is False
    hidden = client.delete(f"/v1/note-types/{basic['note_type_id']}")
    assert hidden.status_code == 204

    restored = client.post(f"/v1/note-types/{basic['note_type_id']}/restore")
    assert restored.status_code == 200, restored.text
    body = restored.json()
    assert body["name"] == "Basic"
    assert body["key"] == "basic"
    assert body["is_builtin"] is True
    assert body["quick_add"] is True
    assert body["latex_header"].startswith("\\documentclass")
    assert body["latex_svg"] is False
    assert "basic" in _by_key(client)

    current = _defaults(client)["basic"]
    assert current["hidden"] is False
    assert current["modified"] is False
    assert current["current_name"] == "Basic"

    again = client.post(f"/v1/note-types/{basic['note_type_id']}/restore")
    assert again.status_code == 200, again.text
    assert again.json()["name"] == "Basic"


def test_restore_avoids_a_name_held_by_a_custom_copy(client: TestClient) -> None:
    basic = _by_key(client)["basic"]
    renamed = client.patch(
        f"/v1/note-types/{basic['note_type_id']}",
        json={"name": "Everyday"},
    )
    assert renamed.status_code == 200, renamed.text
    cloned = client.post(
        "/v1/note-types",
        json={"name": "Basic", "clone_from": "cloze"},
    )
    assert cloned.status_code == 201, cloned.text
    copy = cloned.json()

    restored = client.post(f"/v1/note-types/{basic['note_type_id']}/restore")
    assert restored.status_code == 200, restored.text
    body = restored.json()
    assert body["key"] == "basic"
    assert body["name"] == "Basic (restored)"
    listed = _by_key(client)
    assert listed["basic"]["name"] == "Basic (restored)"
    assert listed[copy["key"]]["name"] == "Basic"


def test_restore_defers_to_a_materialized_copy(client: TestClient) -> None:
    basic = _by_key(client)["basic"]
    materialized = client.put(
        f"/v1/note-types/{basic['note_type_id']}/fields",
        json={
            "fields": [
                _field("front", "front"),
                _field("back", "back"),
            ],
            "sort_field_index": 0,
        },
    )
    assert materialized.status_code == 200, materialized.text
    copy = materialized.json()
    assert copy["is_builtin"] is False
    assert copy["name"] == "Basic"
    assert "basic" not in _by_key(client)

    restored = client.post(f"/v1/note-types/{basic['note_type_id']}/restore")
    assert restored.status_code == 200, restored.text
    assert restored.json()["name"] == "Basic (restored)"
    listed = _by_key(client)
    assert listed["basic"]["is_builtin"] is True
    assert listed[copy["key"]]["is_builtin"] is False


def test_restore_rejects_a_custom_note_type(client: TestClient) -> None:
    clone = client.post(
        "/v1/note-types",
        json={"name": "Restore target", "clone_from": "basic"},
    )
    assert clone.status_code == 201, clone.text
    refused = client.post(
        f"/v1/note-types/{clone.json()['note_type_id']}/restore"
    )
    assert refused.status_code == 404


def test_multiple_choice_uses_choice_1_through_choice_12(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    cloned = client.post(
        "/v1/note-types",
        json={"name": "Twelve choices", "clone_from": "multiple_choice"},
    )
    assert cloned.status_code == 201, cloned.text
    clone = cloned.json()
    existing = {field["name"]: field for field in clone["fields"]}
    sort_index = next(
        (
            index
            for index, field in enumerate(clone["fields"])
            if field["sort_field"]
        ),
        0,
    )
    order = [
        "front",
        *[f"choice_{index}" for index in range(1, 13)],
        "correct",
        "explanation",
    ]
    fields = [
        _field(
            name,
            name if name in existing else None,
            description=existing[name]["description"],
            font_name=existing[name]["font_name"],
            font_size=existing[name]["font_size"],
            html_editor=existing[name]["html_editor"],
            rtl=existing[name]["rtl"],
            collapsed=existing[name]["collapsed"],
            exclude_from_search=existing[name]["exclude_from_search"],
        )
        if name in existing
        else _field(name)
        for name in order
    ]
    updated = client.put(
        f"/v1/note-types/{clone['note_type_id']}/fields",
        json={"fields": fields, "sort_field_index": sort_index},
    )
    assert updated.status_code == 200, updated.text
    names = [field["name"] for field in updated.json()["fields"]]
    assert names == order
    assert updated.json()["templates"][0]["render"]["choice_fields"] == [
        f"choice_{index}" for index in range(1, 13)
    ]

    enabled = client.put(
        f"/v1/note-types/{clone['note_type_id']}/options",
        json={"allows_multiple_correct": True},
    )
    assert enabled.status_code == 200, enabled.text

    note = client.post(
        "/v1/notes",
        json={
            "note_type": clone["key"],
            "deck_id": deck["deck_id"],
            "fields": {
                "front": "Pick the last two",
                **{
                    f"choice_{index}": f"Choice {index}"
                    for index in range(1, 13)
                },
                "correct": "k,l",
            },
        },
    )
    assert note.status_code == 201, note.text
    card_id = note.json()["cards"][0]["card_id"]

    stream = client.get("/v1/review/queue")
    assert stream.status_code == 200, stream.text
    content = next(
        entry["content"]
        for entry in stream.json()["items"]
        if entry["card_id"] == card_id
    )
    assert len(content["options"]) == 12
    assert content["multiple_correct_answers"] is True
    assert all(option["is_correct"] is None for option in content["options"])

    served = client.post(
        "/v1/presentations",
        json={"card_id": card_id, "session_id": None},
    )
    assert served.status_code == 201, served.text
    presentation = served.json()
    assert len(presentation["options"]) == 12
    assert [option["display_position"] for option in presentation["options"]] == list(
        range(12)
    )
    correct = [
        option["option_id"]
        for option in presentation["options"]
        if option["text"] in {"Choice 11", "Choice 12"}
    ]
    assert len(correct) == 2
    answered = client.post(
        f"/v1/presentations/{presentation['presentation_id']}/answer",
        json={"selected_option_ids": correct},
    )
    assert answered.status_code == 200, answered.text
    assert answered.json()["is_correct"] is True

    refused = client.put(
        f"/v1/note-types/{clone['note_type_id']}/fields",
        json={
            "fields": [*fields, _field("choice_13")],
            "sort_field_index": sort_index,
        },
    )
    assert refused.status_code == 422
    assert "choice_1 through choice_12" in refused.text


def _hide_custom_type(client: TestClient, deck_id: str, name: str) -> None:
    """Delete a type that has review history, which leaves a hidden tombstone."""
    clone = client.post(
        "/v1/note-types",
        json={"name": name, "clone_from": "basic"},
    ).json()
    note = client.post(
        "/v1/notes",
        json={
            "note_type": clone["key"],
            "deck_id": deck_id,
            "fields": {"front": "Question", "back": "Answer"},
        },
    )
    assert note.status_code == 201, note.text
    deleted_note = client.delete(f"/v1/notes/{note.json()['note_id']}")
    assert deleted_note.status_code in (200, 204), deleted_note.text
    deleted_type = client.delete(f"/v1/note-types/{clone['note_type_id']}")
    assert deleted_type.status_code == 204, deleted_type.text
    assert name not in _by_key(client)


def test_hidden_note_type_names_need_explicit_reuse(client: TestClient) -> None:
    deck = client.get("/v1/decks").json()[0]

    _hide_custom_type(client, deck["deck_id"], "Reusable hidden")
    fresh = client.post(
        "/v1/note-types",
        json={"name": "Fresh copy", "clone_from": "basic"},
    ).json()
    blocked = client.patch(
        f"/v1/note-types/{fresh['note_type_id']}",
        json={"name": "Reusable hidden"},
    )
    assert blocked.status_code == 409, blocked.text
    assert blocked.json()["error"]["code"] == "note_type_name_reserved"
    assert "deleted note type" in blocked.json()["error"]["message"]

    renamed = client.patch(
        f"/v1/note-types/{fresh['note_type_id']}",
        json={"name": "Reusable hidden", "reuse_reserved_name": True},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Reusable hidden"

    _hide_custom_type(client, deck["deck_id"], "Reusable clone")
    blocked_clone = client.post(
        "/v1/note-types",
        json={"name": "Reusable clone", "clone_from": "basic"},
    )
    assert blocked_clone.status_code == 409, blocked_clone.text
    cloned = client.post(
        "/v1/note-types",
        json={
            "name": "Reusable clone",
            "clone_from": "basic",
            "reuse_reserved_name": True,
        },
    )
    assert cloned.status_code == 201, cloned.text
    assert cloned.json()["name"] == "Reusable clone"


def test_purging_deleted_notes_frees_the_hidden_type_name(
    client: TestClient,
) -> None:
    deck = client.get("/v1/decks").json()[0]
    name = "Purged hidden"
    clone = client.post(
        "/v1/note-types",
        json={"name": name, "clone_from": "basic"},
    ).json()
    note = client.post(
        "/v1/notes",
        json={
            "note_type": clone["key"],
            "deck_id": deck["deck_id"],
            "fields": {"front": "Question", "back": "Answer"},
        },
    ).json()
    assert client.delete(f"/v1/notes/{note['note_id']}").status_code in (200, 204)
    assert client.delete(f"/v1/note-types/{clone['note_type_id']}").status_code == 204

    fresh = client.post(
        "/v1/note-types",
        json={"name": "Purged fresh", "clone_from": "basic"},
    ).json()
    blocked = client.patch(
        f"/v1/note-types/{fresh['note_type_id']}",
        json={"name": name},
    )
    assert blocked.status_code == 409
    assert "1 deleted note(s)" in blocked.json()["error"]["message"]

    purged = client.post(
        "/v1/recycle-bin/notes/purge",
        json={"note_ids": [note["note_id"]]},
    )
    assert purged.status_code == 200, purged.text
    assert purged.json()["purged"] == [note["note_id"]]

    # The tombstone had nothing left to preserve, so the name is free.
    renamed = client.patch(
        f"/v1/note-types/{fresh['note_type_id']}",
        json={"name": name},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == name
