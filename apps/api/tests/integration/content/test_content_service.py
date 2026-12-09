"""Content service behavior: authoring, deletion, importance, retention, groups."""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fsrs_core.domain.card import State
from fsrs_core.domain.preset import SchedulingPreset
from fsrs_core.kernel.errors import CardNotFound, ConcurrencyConflict, PresetNotFound
from fsrs_core.kernel.ids import CardId, PresetId, UserId
from sqlalchemy import insert, update

from fsrs_cards_api.composition import AppContext
from fsrs_cards_api.infrastructure.database.models import users
from fsrs_cards_api.infrastructure.fsrs_adapter.models import cards
from fsrs_cards_api.modules.content.errors import (
    CardDefinitionNotFound,
    DeckHasChildren,
    DeckHasNotes,
    DeckNotFound,
    DuplicateName,
    GroupNotFound,
    InvalidCardAction,
    InvalidDeck,
    InvalidGroup,
    InvalidImportance,
    InvalidImportanceLabels,
    InvalidNote,
    InvalidSettings,
    InvalidWeightProfile,
    NoteNotFound,
    NoteTypeNotFound,
    PresetReferencedByDeck,
    WeightProfileNotFound,
)
from fsrs_cards_api.modules.content.models import (
    CreateNoteCommand,
    NoteOptionInput,
    NoteView,
    UpdateNoteCommand,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.content.suggestion_settings import (
    DEFAULT_SUGGESTION_SETTINGS,
    SuggestionSettingsPatch,
)


def _deck_id(service: ContentService, user: UserId) -> UUID:
    return service.list_decks(user)[0].id


def _basic(
    service: ContentService,
    user: UserId,
    *,
    deck_id: UUID | None = None,
    front: str = "Question",
    back: str = "Answer",
    tags: tuple[str, ...] = (),
    importance_tier: int | None = None,
) -> NoteView:
    return service.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=deck_id or _deck_id(service, user),
            fields={"front": front, "back": back},
            tags=tags,
            importance_tier=importance_tier,
        ),
    )


def test_builtin_note_types_are_seeded(content: ContentService, user: UserId) -> None:
    note_types = {
        note_type.key: note_type for note_type in content.list_note_types(user)
    }
    assert set(note_types) == {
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
    assert len(note_types["basic"].templates) == 1
    assert len(note_types["basic_reversed"].templates) == 2
    assert len(note_types["cloze"].templates) == 1
    assert len(note_types["multiple_choice"].templates) == 1
    assert [field.name for field in note_types["basic"].fields] == [
        "front",
        "back",
        "source",
    ]
    assert [field.name for field in note_types["cloze"].fields] == [
        "text",
        "back_extra",
        "source",
    ]
    assert note_types["basic"].quick_add is True
    assert note_types["cloze"].quick_add is True
    assert all(
        note_type.quick_add is False
        for key, note_type in note_types.items()
        if key not in {"basic", "cloze"}
    )


def test_ensure_defaults_is_idempotent(content: ContentService, user: UserId) -> None:
    content.ensure_defaults(user)
    assert len(content.list_presets(user)) == 1
    assert len(content.list_decks(user)) == 1
    assert content.list_decks(user)[0].name == "Default"
    settings = content.get_settings(user)
    assert settings.timezone == "UTC" and settings.version == 1
    assert [label.tier for label in content.get_importance_labels(user)] == [1, 2, 3]


def test_create_basic_note_creates_one_card(
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user, front="What is FSRS?", back="A scheduler", tags=("  FSRS ", "fsrs"))
    assert note.note.note_type_key == "basic"
    assert note.note.fields == {
        "front": "What is FSRS?",
        "back": "A scheduler",
        "source": "",
    }
    assert note.tags == ("fsrs",)
    assert len(note.cards) == 1
    card = note.cards[0]
    assert card.definition.template_key == "basic_forward"
    assert card.importance == 3
    assert card.importance_source == "default"
    assert card.card.reps == 0
    assert content.list_tags(user)[0].name == "fsrs"
    assert content.list_tags(user)[0].note_count == 1


def test_basic_answer_is_optional_on_every_basic_note_type(
    content: ContentService,
    user: UserId,
) -> None:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=_deck_id(content, user),
            fields={"front": "Question only"},
        ),
    )
    assert note.note.fields == {
        "front": "Question only",
        "back": "",
        "source": "",
    }
    assert len(note.cards) == 1

    types = {item.key: item for item in content.list_note_types(user)}
    for key in (
        "basic",
        "basic_reversed",
        "basic_optional_reversed",
        "basic_type_in_answer",
    ):
        back = next(field for field in types[key].fields if field.name == "back")
        assert back.required is False, key

    with pytest.raises(InvalidNote):
        content.create_note(
            user,
            CreateNoteCommand(
                note_type_key="basic",
                deck_id=_deck_id(content, user),
                fields={"front": "   "},
            ),
        )


def test_basic_reversed_creates_two_independent_cards(
    content: ContentService,
    user: UserId,
) -> None:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic_reversed",
            deck_id=_deck_id(content, user),
            fields={"front": "Front", "back": "Back"},
            importance_tier=1,
        ),
    )
    assert {card.definition.template_key for card in note.cards} == {
        "basic_forward",
        "basic_reverse",
    }
    assert len({card.card.id for card in note.cards}) == 2
    assert all(card.importance == 1 for card in note.cards)
    assert all(card.importance_source == "note" for card in note.cards)


def test_cloze_creates_one_card_per_ordinal_and_reconciles_on_edit(
    content: ContentService,
    user: UserId,
) -> None:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="cloze",
            deck_id=_deck_id(content, user),
            fields={"text": "{{c1::One}} and {{c2::Two}}"},
        ),
    )
    cards = {card.definition.ordinal: card for card in note.cards}
    assert set(cards) == {1, 2}
    first_card_id = cards[1].card.id

    updated = content.update_note(
        user,
        note.note.id,
        UpdateNoteCommand(fields={"text": "{{c1::One}} and {{c3::Three}}"}),
    )
    new_cards = {card.definition.ordinal: card for card in updated.cards}
    assert set(new_cards) == {1, 3}
    assert new_cards[1].card.id == first_card_id
    assert new_cards[3].card.id != cards[2].card.id

    only_one = content.update_note(
        user,
        note.note.id,
        UpdateNoteCommand(fields={"text": "{{c1::One}} only"}),
    )
    assert {card.definition.ordinal for card in only_one.cards} == {1}


def test_cloze_answer_appends_back_extra(
    content: ContentService,
    user: UserId,
) -> None:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="cloze",
            deck_id=_deck_id(content, user),
            fields={
                "text": "The {{c1::heart}} pumps blood",
                "back_extra": "**Note**",
                "source": "Gray's",
            },
        ),
    )
    card_id = note.cards[0].card.id
    rendered = content.card_contents(user, (card_id,))[card_id]
    assert rendered.question == "The [...] pumps blood"
    assert rendered.answer == "The heart pumps blood<br>\n**Note**\n\nGray's"
    assert rendered.answer_only == "The heart pumps blood<br>\n**Note**"

    updated = content.update_note(
        user,
        note.note.id,
        UpdateNoteCommand(
            fields={"text": "The {{c1::heart}} pumps blood", "back_extra": "  "}
        ),
    )
    blank_card_id = updated.cards[0].card.id
    blank = content.card_contents(user, (blank_card_id,))[blank_card_id]
    assert blank.answer == "The heart pumps blood"


MEDIA_REF = "![cell](media:00000000-0000-4000-8000-00000000abcd)"


def _occlusion_shapes() -> list[dict[str, object]]:
    return [{"id": "m1", "kind": "rect", "points": [[0.1, 0.1], [0.2, 0.2]]}]


def _occlusion(
    *,
    extra_shape: bool = False,
    reveal_all: bool = False,
    first_point: float = 0.1,
) -> str:
    shapes: list[dict[str, object]] = [
        {
            "id": "s1",
            "kind": "rect",
            "group": "g1",
            "points": [[first_point, 0.1], [0.3, 0.3]],
            "fill": "#E5FF73",
        },
        {
            "id": "s2",
            "kind": "ellipse",
            "group": "g1",
            "points": [[0.4, 0.4], [0.6, 0.6]],
        },
        {
            "id": "s3",
            "kind": "polygon",
            "points": [[0.7, 0.7], [0.8, 0.7], [0.75, 0.9]],
        },
    ]
    if extra_shape:
        shapes.append(
            {"id": "s4", "kind": "rect", "points": [[0.1, 0.6], [0.2, 0.8]]}
        )
    return json.dumps(
        {
            "version": 1,
            "mode": "hide_all_reveal_all" if reveal_all else "hide_all_guess_one",
            "shapes": shapes,
        }
    )


def test_image_occlusion_generates_one_card_per_group(
    content: ContentService,
    user: UserId,
) -> None:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="image_occlusion",
            deck_id=_deck_id(content, user),
            fields={
                "occlusion": _occlusion(),
                "image": MEDIA_REF,
                "header": "Cell",
                "back_extra": "Mitochondria",
            },
        ),
    )
    cards = {card.definition.ordinal: card for card in note.cards}
    assert set(cards) == {0, 1}

    first = content.card_contents(user, (cards[0].card.id,))[cards[0].card.id]
    assert first.kind == "image_occlusion"
    assert first.question == "Cell"
    assert first.answer == "Cell<br>\nMitochondria"
    assert first.occlusion is not None
    assert first.occlusion.media_id == "00000000-0000-4000-8000-00000000abcd"
    assert first.occlusion.image_alt == "cell"
    assert first.occlusion.mode == "hide_all_guess_one"
    assert first.occlusion.target_group == "g1"
    assert len(first.occlusion.shapes) == 3
    assert first.occlusion.mask_color == "#ffeba2"
    assert first.occlusion.mask_opacity == 1.0
    filled = next(shape for shape in first.occlusion.shapes if shape.shape_id == "s1")
    assert filled.fill == "#e5ff73"
    second = content.card_contents(user, (cards[1].card.id,))[cards[1].card.id]
    assert second.occlusion is not None
    assert second.occlusion.target_group == "s3"

    kept_id = cards[0].card.id
    edited = content.update_note(
        user,
        note.note.id,
        UpdateNoteCommand(
            fields={
                "occlusion": _occlusion(first_point=0.15),
                "image": MEDIA_REF,
                "header": "Cell",
                "back_extra": "Mitochondria",
            }
        ),
    )
    edited_cards = {card.definition.ordinal: card for card in edited.cards}
    assert edited_cards[0].card.id == kept_id

    added = content.update_note(
        user,
        note.note.id,
        UpdateNoteCommand(
            fields={
                "occlusion": _occlusion(extra_shape=True),
                "image": MEDIA_REF,
            }
        ),
    )
    added_cards = {card.definition.ordinal: card for card in added.cards}
    assert set(added_cards) == {0, 1, 2}
    assert added_cards[0].card.id == kept_id

    single = content.update_note(
        user,
        note.note.id,
        UpdateNoteCommand(
            fields={"occlusion": _occlusion(reveal_all=True), "image": MEDIA_REF}
        ),
    )
    assert {card.definition.ordinal for card in single.cards} == {0}
    reveal = next(card for card in single.cards if card.definition.ordinal == 0)
    content_value = content.card_contents(user, (reveal.card.id,))[reveal.card.id]
    assert content_value.occlusion is not None
    assert content_value.occlusion.target_group == ""


def test_image_occlusion_appends_source_after_the_back(
    content: ContentService,
    user: UserId,
) -> None:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="image_occlusion",
            deck_id=_deck_id(content, user),
            fields={
                "occlusion": _occlusion(),
                "image": MEDIA_REF,
                "header": "Cell",
                "back_extra": "Mitochondria",
                "source": "Histology atlas",
            },
        ),
    )
    card_id = note.cards[0].card.id
    rendered = content.card_contents(user, (card_id,))[card_id]
    assert rendered.answer == "Cell<br>\nMitochondria\n\nHistology atlas"
    assert rendered.answer_only == "Cell<br>\nMitochondria"
    assert rendered.occlusion is not None
    assert rendered.occlusion.back_extra == "Mitochondria\n\nHistology atlas"


def test_image_occlusion_annotations_render_without_cards(
    content: ContentService,
    user: UserId,
) -> None:
    document = json.dumps(
        {
            "version": 1,
            "mode": "hide_all_guess_one",
            "mask_color": "#112233",
            "mask_opacity": 0.5,
            "shapes": [
                {
                    "id": "m1",
                    "kind": "rect",
                    "points": [[0.1, 0.1], [0.3, 0.3]],
                    "angle": 30,
                },
                {
                    "id": "a1",
                    "kind": "arrow",
                    "points": [[0.1, 0.1], [0.5, 0.5]],
                },
                {
                    "id": "t1",
                    "kind": "text",
                    "points": [[0.6, 0.6]],
                    "text": "Label",
                    "font_size": 0.08,
                },
            ],
        }
    )
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="image_occlusion",
            deck_id=_deck_id(content, user),
            fields={"occlusion": document, "image": MEDIA_REF},
        ),
    )
    assert len(note.cards) == 1
    card = note.cards[0]
    payload = content.card_contents(user, (card.card.id,))[card.card.id]
    assert payload.occlusion is not None
    assert payload.occlusion.mask_color == "#112233"
    assert payload.occlusion.mask_opacity == 0.5
    assert {shape.kind for shape in payload.occlusion.shapes} == {
        "rect",
        "arrow",
        "text",
    }
    rotated = next(
        shape for shape in payload.occlusion.shapes if shape.kind == "rect"
    )
    assert rotated.angle == 30.0
    labelled = next(
        shape for shape in payload.occlusion.shapes if shape.kind == "text"
    )
    assert labelled.font_size == 0.08


def test_image_occlusion_rejects_invalid_masks_and_images(
    content: ContentService,
    user: UserId,
) -> None:
    base = {"occlusion": _occlusion(), "image": MEDIA_REF}
    for fields in (
        {**base, "occlusion": "not json"},
        {**base, "occlusion": json.dumps({"version": 1, "shapes": []})},
        {
            **base,
            "occlusion": json.dumps(
                {
                    "version": 1,
                    "shapes": [
                        {
                            "id": "t1",
                            "kind": "text",
                            "points": [[0.5, 0.5]],
                            "text": "label",
                        }
                    ],
                }
            ),
        },
        {
            **base,
            "occlusion": json.dumps(
                {
                    "version": 1,
                    "shapes": [
                        {
                            "id": "a1",
                            "kind": "arrow",
                            "points": [[0.1, 0.1]],
                        }
                    ],
                }
            ),
        },
        {**base, "occlusion": json.dumps({"version": 1, "mask_color": "red", "shapes": _occlusion_shapes()})},
        {**base, "occlusion": json.dumps({"version": 1, "mask_opacity": 2, "shapes": _occlusion_shapes()})},
        {
            **base,
            "occlusion": json.dumps(
                {
                    "version": 1,
                    "shapes": [
                        {
                            "id": "m1",
                            "kind": "rect",
                            "points": [[0.1, 0.1], [0.2, 0.2]],
                            "angle": "sideways",
                        }
                    ],
                }
            ),
        },
        {
            **base,
            "occlusion": json.dumps(
                {
                    "version": 1,
                    "shapes": [
                        {
                            "id": "m1",
                            "kind": "rect",
                            "points": [[0.1, 0.1], [0.2, 0.2]],
                            "fill": "yellow",
                        }
                    ],
                }
            ),
        },
        {
            **base,
            "occlusion": json.dumps(
                {
                    "version": 1,
                    "shapes": [
                        {
                            "id": "t1",
                            "kind": "text",
                            "points": [[0.5, 0.5]],
                            "text": "Label",
                            "font_size": 2,
                        }
                    ],
                }
            ),
        },
        {**base, "image": "https://example.com/cell.png"},
    ):
        with pytest.raises(InvalidNote):
            content.create_note(
                user,
                CreateNoteCommand(
                    note_type_key="image_occlusion",
                    deck_id=_deck_id(content, user),
                    fields=fields,
                ),
            )


def test_cloze_requires_a_deletion(content: ContentService, user: UserId) -> None:
    with pytest.raises(InvalidNote):
        content.create_note(
            user,
            CreateNoteCommand(
                note_type_key="cloze",
                deck_id=_deck_id(content, user),
                fields={"text": "no deletions"},
            ),
        )


def test_multiple_choice_authoring_and_option_edits(
    content: ContentService,
    user: UserId,
) -> None:
    deck_id = _deck_id(content, user)
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="multiple_choice",
            deck_id=deck_id,
            fields={
                "front": "Pick one",
                "choice_1": "A",
                "choice_2": "B",
                "choice_3": "C",
                "correct": "a",
            },
        ),
    )
    assert len(note.cards) == 1
    assert [option.position for option in note.options] == [0, 1, 2]
    assert [option.text for option in note.options] == ["A", "B", "C"]
    assert [option.is_correct for option in note.options] == [True, False, False]

    updated = content.update_note(
        user,
        note.note.id,
        UpdateNoteCommand(
            fields={
                "front": "Pick one",
                "choice_1": "A2",
                "choice_2": "B2",
                "choice_3": "C",
                "choice_4": "D",
                "correct": "a",
            }
        ),
    )
    assert [option.position for option in updated.options] == [0, 1, 2, 3]
    assert [option.text for option in updated.options] == ["A2", "B2", "C", "D"]
    assert [option.is_correct for option in updated.options] == [
        True,
        False,
        False,
        False,
    ]
    # The field text loses an authoring prefix.
    prefixed = content.update_note(
        user,
        note.note.id,
        UpdateNoteCommand(
            fields={
                "front": "Pick one",
                "choice_1": "a. A2",
                "choice_2": "b. B2",
                "choice_3": "c. C",
                "correct": "(c)",
            }
        ),
    )
    assert [option.text for option in prefixed.options] == ["A2", "B2", "C"]
    assert [option.is_correct for option in prefixed.options] == [
        False,
        False,
        True,
    ]
    assert prefixed.note.fields["correct"] == "c"


def test_builtin_uworld_qbank_renders_tag_footer(
    content: ContentService,
    user: UserId,
) -> None:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="uworld_qbank",
            deck_id=_deck_id(content, user),
            fields={
                "front": "Stem",
                "choice_1": "A",
                "choice_2": "B",
                "correct": "b",
                "explanation": "Because.",
                "user_notes": "Mine",
                "agent_notes": "AI",
                "source": "Uworld Qbank 2026",
                "question_id": "18889",
            },
            tags=(
                "uworld::subject::pharmacology",
                "uworld::system::cardiovascular-system",
                "uworld::topic::malignant-hypertension",
            ),
        ),
    )
    assert len(note.cards) == 1
    card_id = note.cards[0].card.id
    rendered = content.card_contents(user, (card_id,))[card_id]
    assert "Correct answer(s):" in rendered.answer
    assert "Subject:" in rendered.answer
    assert "Pharmacology" in rendered.answer
    assert "Cardiovascular system" in rendered.answer
    assert "Malignant hypertension" in rendered.answer


@pytest.mark.parametrize(
    "fields",
    [
        {"front": "Pick one", "choice_1": "Only", "correct": "a"},
        {"front": "Pick one", "choice_1": " ", "choice_2": "B", "correct": "b"},
        {"front": "Pick one", "choice_1": "A", "choice_2": "B", "correct": ""},
        {"front": "Pick one", "choice_1": "A", "choice_2": "B", "correct": "c"},
        {
            "front": "Pick one",
            "choice_1": "A",
            "choice_2": "B",
            "correct": "a,b",
        },
        {
            "front": "Pick one",
            "choice_1": "A",
            "choice_2": "A",
            "correct": "a",
        },
        {
            "front": "Pick one",
            "choice_1": "a. A",
            "choice_2": "c. B",
            "correct": "a",
        },
    ],
)
def test_multiple_choice_validation(
    content: ContentService,
    user: UserId,
    fields: dict[str, str],
) -> None:
    with pytest.raises(InvalidNote):
        content.create_note(
            user,
            CreateNoteCommand(
                note_type_key="multiple_choice",
                deck_id=_deck_id(content, user),
                fields=fields,
            ),
        )


def test_multiple_choice_rejects_the_legacy_options_payload(
    content: ContentService,
    user: UserId,
) -> None:
    with pytest.raises(InvalidNote):
        content.create_note(
            user,
            CreateNoteCommand(
                note_type_key="multiple_choice",
                deck_id=_deck_id(content, user),
                fields={
                    "front": "Pick one",
                    "choice_1": "A",
                    "choice_2": "B",
                    "correct": "a",
                },
                options=(NoteOptionInput("A", True), NoteOptionInput("B", False)),
            ),
        )


def test_editing_fields_never_touches_fsrs_state(
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    before = note.cards[0].card
    updated = content.update_note(
        user,
        note.note.id,
        UpdateNoteCommand(fields={"front": "New front", "back": "New back"}),
    )
    after = updated.cards[0].card
    assert after.id == before.id
    assert after.state == before.state
    assert after.due == before.due
    assert after.stability == before.stability
    assert after.difficulty == before.difficulty
    assert after.reps == before.reps
    assert after.version == before.version


def test_unknown_fields_and_types_are_rejected(
    content: ContentService,
    user: UserId,
) -> None:
    with pytest.raises(NoteTypeNotFound):
        content.create_note(
            user,
            CreateNoteCommand(
                note_type_key="mystery",
                deck_id=_deck_id(content, user),
                fields={},
            ),
        )
    with pytest.raises(InvalidNote):
        content.create_note(
            user,
            CreateNoteCommand(
                note_type_key="basic",
                deck_id=_deck_id(content, user),
                fields={"front": "x", "back": "y", "extra": "z"},
            ),
        )


def test_deleting_one_card_keeps_the_note(
    content: ContentService,
    user: UserId,
) -> None:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic_reversed",
            deck_id=_deck_id(content, user),
            fields={"front": "F", "back": "B"},
        ),
    )
    forward = next(
        card for card in note.cards if card.definition.template_key == "basic_forward"
    )
    content.delete_card_definition(user, forward.definition.id)
    remaining = content.get_note(user, note.note.id)
    assert len(remaining.cards) == 1
    assert remaining.cards[0].definition.template_key == "basic_reverse"


def test_deleting_a_card_by_card_id_keeps_the_note(
    content: ContentService,
    user: UserId,
) -> None:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic_reversed",
            deck_id=_deck_id(content, user),
            fields={"front": "F", "back": "B"},
        ),
    )
    forward = next(
        card for card in note.cards if card.definition.template_key == "basic_forward"
    )
    content.delete_card(user, forward.card.id)
    remaining = content.get_note(user, note.note.id)
    assert len(remaining.cards) == 1
    assert remaining.cards[0].definition.template_key == "basic_reverse"
    with pytest.raises(CardDefinitionNotFound):
        content.delete_card(user, forward.card.id)


def test_deleting_the_last_card_deletes_the_note(
    content: ContentService,
    user: UserId,
) -> None:
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic",
            deck_id=_deck_id(content, user),
            fields={"front": "Only", "back": "Card"},
        ),
    )
    content.delete_card(user, note.cards[0].card.id)
    with pytest.raises(NoteNotFound):
        content.get_note(user, note.note.id)


def test_deleting_a_note_hides_all_cards_but_keeps_scheduling_rows(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    fsrs_card_id = note.cards[0].card.id
    content.delete_note(user, note.note.id)
    with pytest.raises(NoteNotFound):
        content.get_note(user, note.note.id)
    assert content.list_notes(user).items == ()
    with context.uow_factory() as uow:
        assert uow.cards.get(user, CardId(fsrs_card_id)) is not None
    # The scheduling row survives, but the card is no longer authorable.
    with pytest.raises(CardDefinitionNotFound):
        content.get_card_importance(user, fsrs_card_id)
    with pytest.raises(CardDefinitionNotFound):
        content.set_card_importance(user, fsrs_card_id, 1)
    with pytest.raises(CardNotFound):
        content.get_card_importance(user, uuid4())


def test_deck_state_counts_are_owned_per_deck(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    default_deck = content.list_decks(user)[0]
    preset_id = default_deck.preset_id
    deck_a = content.create_deck(user, name="Counts A", preset_id=preset_id)
    deck_b = content.create_deck(user, name="Counts B", preset_id=preset_id)
    notes_a = [_basic(content, user, deck_id=deck_a.id) for _ in range(3)]
    _basic(content, user, deck_id=deck_b.id)
    card_ids = [note.cards[0].card.id for note in notes_a]
    now = datetime.now(UTC)

    with context.session_factory() as session:
        session.execute(
            update(cards)
            .where(cards.c.user_id == user, cards.c.card_id == card_ids[0])
            .values(state=State.LEARNING.value, due=now)
        )
        session.execute(
            update(cards)
            .where(cards.c.user_id == user, cards.c.card_id == card_ids[1])
            .values(state=State.REVIEW.value, due=now, stability=30.0)
        )
        session.execute(
            update(cards)
            .where(cards.c.user_id == user, cards.c.card_id == card_ids[2])
            .values(
                state=State.REVIEW.value,
                due=now + timedelta(days=7),
                stability=5.0,
            )
        )
        session.commit()

    counts = {entry.deck_id: entry for entry in content.deck_counts(user)}
    a = counts[deck_a.id]
    assert (a.new, a.learn, a.due) == (0, 1, 1)
    assert (a.total, a.mature, a.young) == (3, 1, 1)
    b = counts[deck_b.id]
    assert (b.new, b.learn, b.due) == (1, 0, 0)
    assert (b.total, b.mature, b.young) == (1, 0, 0)


def test_deck_counts_exclude_suspended_and_buried(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    default_deck = content.list_decks(user)[0]
    deck = content.create_deck(
        user,
        name="Counts Active",
        preset_id=default_deck.preset_id,
    )
    notes = [_basic(content, user, deck_id=deck.id) for _ in range(9)]
    card_ids = [note.cards[0].card.id for note in notes]
    now = context.clock.now_utc()

    def scheduled(state: State, stability: float) -> dict[str, object]:
        return {
            "state": state.value,
            "step": None if state is State.REVIEW else 0,
            "due": now,
            "last_review": now,
            "stability": stability,
            "difficulty": 5.0,
            "reps": 1,
            "lapses": 0,
        }

    values = {
        1: scheduled(State.LEARNING, 1.0),
        2: scheduled(State.REVIEW, 30.0),
        3: scheduled(State.REVIEW, 5.0),
        5: scheduled(State.LEARNING, 1.0),
        6: scheduled(State.REVIEW, 30.0),
        8: scheduled(State.REVIEW, 5.0),
    }

    with context.session_factory() as session:
        for index, card_values in values.items():
            session.execute(
                update(cards)
                .where(
                    cards.c.user_id == user,
                    cards.c.card_id == card_ids[index],
                )
                .values(**card_values)
            )
        session.commit()

    for index in (4, 5, 6):
        content.suspend_card(user, card_ids[index])
    for index in (7, 8):
        content.bury_card(user, card_ids[index])

    counts = {entry.deck_id: entry for entry in content.deck_counts(user)}
    active = counts[deck.id]
    assert (active.new, active.learn, active.due) == (1, 1, 2)
    assert (active.total, active.mature, active.young) == (4, 1, 1)

    content.unsuspend_card(user, card_ids[4])
    content.unbury_card(user, card_ids[7])
    counts = {entry.deck_id: entry for entry in content.deck_counts(user)}
    restored = counts[deck.id]
    assert (restored.new, restored.learn, restored.due) == (3, 1, 2)
    assert restored.total == 6


def test_deck_counts_treat_review_due_later_today_as_due(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    deck = content.list_decks(user)[0]
    note = _basic(content, user, deck_id=deck.id)
    card_id = note.cards[0].card.id
    now = datetime.now(UTC)
    settings = content.get_settings(user)
    day_end = settings.calendar.day_end(settings.calendar.study_day(now))
    due = now + (day_end - now) / 2

    with context.session_factory() as session:
        session.execute(
            update(cards)
            .where(cards.c.user_id == user, cards.c.card_id == card_id)
            .values(state=State.REVIEW.value, due=due, stability=5.0)
        )
        session.commit()

    counts = {entry.deck_id: entry for entry in content.deck_counts(user)}
    assert counts[deck.id].due == 1


def test_deck_rules_and_moves(content: ContentService, user: UserId) -> None:
    default_deck = content.list_decks(user)[0]
    preset_id = default_deck.preset_id
    parent = content.create_deck(user, name="Parent", preset_id=preset_id)
    child = content.create_deck(
        user,
        name="Child",
        preset_id=preset_id,
        parent_id=parent.id,
    )
    note = _basic(content, user, deck_id=parent.id)

    with pytest.raises(DeckHasChildren):
        content.delete_deck(user, parent.id)

    moved = content.update_note(
        user,
        note.note.id,
        UpdateNoteCommand(deck_id=child.id),
    )
    assert moved.note.deck_id == child.id
    with pytest.raises(DeckHasNotes):
        content.delete_deck(user, child.id)

    content.update_note(user, note.note.id, UpdateNoteCommand(deck_id=default_deck.id))
    content.delete_deck(user, child.id)
    with pytest.raises(DeckNotFound):
        content.delete_deck(user, child.id)
    with pytest.raises(InvalidDeck):
        content.update_deck(user, parent.id, parent_id=parent.id, change_parent=True)
    content.delete_deck(user, parent.id)


def test_deck_move_updates_parent_and_rejects_cycles(
    content: ContentService,
    user: UserId,
) -> None:
    default_deck = content.list_decks(user)[0]
    preset_id = default_deck.preset_id
    a = content.create_deck(user, name="Move A", preset_id=preset_id)
    b = content.create_deck(
        user,
        name="Move B",
        preset_id=preset_id,
        parent_id=a.id,
    )
    c = content.create_deck(
        user,
        name="Move C",
        preset_id=preset_id,
        parent_id=b.id,
    )

    moved = content.update_deck(user, c.id, parent_id=a.id, change_parent=True)
    assert moved.parent_id == a.id

    with pytest.raises(InvalidDeck):
        content.update_deck(user, a.id, parent_id=c.id, change_parent=True)

    rooted = content.update_deck(user, c.id, parent_id=None, change_parent=True)
    assert rooted.parent_id is None

    by_name = {deck.name: deck for deck in content.list_decks(user)}
    assert by_name["Move B"].parent_id == a.id
    assert by_name["Move C"].parent_id is None
    assert by_name["Move C"].name == "Move C"


def test_move_deck_reorders_between_siblings_and_across_parents(
    content: ContentService,
    user: UserId,
) -> None:
    default_deck = content.list_decks(user)[0]
    preset_id = default_deck.preset_id
    a = content.create_deck(user, name="Order A", preset_id=preset_id)
    b = content.create_deck(user, name="Order B", preset_id=preset_id)
    c = content.create_deck(user, name="Order C", preset_id=preset_id)

    moved = content.move_deck(user, c.id, parent_id=None, position=1)
    assert moved.parent_id is None
    assert moved.position == 1
    by_name = {deck.name: deck for deck in content.list_decks(user)}
    assert by_name["Order C"].position == 1
    assert by_name["Order A"].position == 2
    assert by_name["Order B"].position == 3
    assert by_name["Default"].position == 0

    content.move_deck(user, b.id, parent_id=a.id, position=0)
    content.move_deck(user, c.id, parent_id=a.id, position=0)
    by_name = {deck.name: deck for deck in content.list_decks(user)}
    assert by_name["Order C"].parent_id == a.id
    assert by_name["Order C"].position == 0
    assert by_name["Order B"].parent_id == a.id
    assert by_name["Order B"].position == 1

    root_positions = sorted(
        deck.position for deck in by_name.values() if deck.parent_id is None
    )
    assert root_positions == list(range(len(root_positions)))

    with pytest.raises(InvalidDeck):
        content.move_deck(user, a.id, parent_id=c.id, position=0)
    with pytest.raises(InvalidDeck):
        content.move_deck(user, a.id, parent_id=a.id, position=0)


def test_retention_precedence_nearest_ancestor_and_card_override(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    default_deck = content.list_decks(user)[0]
    preset_id = default_deck.preset_id
    content.update_deck(
        user,
        default_deck.id,
        retention_override=0.85,
        change_retention=True,
    )
    child = content.create_deck(
        user,
        name="Child",
        preset_id=preset_id,
        parent_id=default_deck.id,
    )
    note = _basic(content, user, deck_id=child.id)
    card_id = note.cards[0].card.id

    retention = content.resolve_card_retention(user, card_id)
    assert retention.retention == pytest.approx(0.85)
    assert retention.source == "deck"

    content.update_deck(
        user,
        child.id,
        retention_override=0.8,
        change_retention=True,
    )
    retention = content.resolve_card_retention(user, card_id)
    assert retention.retention == pytest.approx(0.8)
    assert retention.source == "deck"

    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))
        assert card is not None
        uow.cards.save(
            user,
            replace(card, retention_override=0.7),
            expected_version=card.version,
        )
        uow.commit()
    retention = content.resolve_card_retention(user, card_id)
    assert retention.retention == pytest.approx(0.7)
    assert retention.source == "card"


def test_importance_setting_and_labels(
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    assert content.get_card_importance(user, card_id).tier == 3
    assert content.set_card_importance(user, card_id, 1).tier == 1
    resolved = content.get_card_importance(user, card_id)
    assert (resolved.tier, resolved.source, resolved.label) == (1, "card", "Vital")
    with pytest.raises(InvalidImportance):
        content.set_card_importance(user, card_id, 4)
    # Clearing the override falls back to the note/deck/default chain.
    cleared = content.set_card_importance(user, card_id, None)
    assert (cleared.tier, cleared.source) == (3, "default")

    labels = content.get_importance_labels(user)
    assert labels[2].label == "Testable"
    saved = content.save_importance_labels(
        user,
        [
            replace(labels[0], label="Must know"),
            replace(labels[1], label="Should know"),
            replace(labels[2], label="Nice to know"),
        ],
    )
    assert [label.label for label in saved] == [
        "Must know",
        "Should know",
        "Nice to know",
    ]
    with pytest.raises(InvalidImportanceLabels):
        content.save_importance_labels(user, labels[:2])
    with pytest.raises(InvalidImportanceLabels):
        content.save_importance_labels(
            user,
            [
                replace(labels[0], value_tenths=10),
                replace(labels[1], value_tenths=50),
                replace(labels[2], value_tenths=20),
            ],
        )


def test_preset_crud_and_version_conflicts(
    content: ContentService,
    user: UserId,
) -> None:
    default_preset = content.list_presets(user)[0]
    created = content.create_preset(
        user,
        name="Exam",
        desired_retention=0.8,
        learning_steps=(30,),
        relearning_steps=(60,),
        new_per_day=5,
        reviews_per_day=50,
    )
    assert created.version == 0
    updated = content.update_preset(
        user,
        created.id,
        expected_version=0,
        desired_retention=0.85,
    )
    assert updated.version == 1
    assert updated.scheduler.desired_retention == pytest.approx(0.85)
    with pytest.raises(ConcurrencyConflict):
        content.update_preset(user, created.id, expected_version=0, name="Stale")
    with pytest.raises(PresetReferencedByDeck):
        content.delete_preset(user, default_preset.id)
    content.delete_preset(user, created.id)
    assert {preset.id for preset in content.list_presets(user)} == {default_preset.id}


def test_settings_update_and_validation(content: ContentService, user: UserId) -> None:
    settings = content.get_settings(user)
    updated = content.update_settings(
        user,
        expected_version=settings.version,
        timezone="Europe/Berlin",
        day_start_hour=3,
    )
    assert updated.timezone == "Europe/Berlin"
    assert updated.day_start_hour == 3
    assert updated.version == 2
    with pytest.raises(ConcurrencyConflict):
        content.update_settings(user, expected_version=1, timezone="UTC")
    with pytest.raises(PresetNotFound):
        content.update_settings(
            user,
            expected_version=2,
            default_preset_id=uuid4(),
            change_default_preset=True,
        )


def test_suggestion_settings_are_per_user_and_validated(
    content: ContentService,
    user: UserId,
) -> None:
    assert content.get_suggestion_settings(user) == DEFAULT_SUGGESTION_SETTINGS

    settings = content.get_settings(user)
    updated = content.update_settings(
        user,
        expected_version=settings.version,
        suggestion_settings=SuggestionSettingsPatch(
            max_tags=9,
            tag_min_similarity=0.40,
            max_decks=6,
            deck_min_similarity=0.50,
        ),
    )
    assert updated.version == settings.version + 1
    stored = content.get_suggestion_settings(user)
    assert stored.max_tags == 9
    assert stored.tag_min_similarity == 0.40
    assert stored.max_decks == 6
    assert stored.deck_min_similarity == 0.50

    partial = content.update_settings(
        user,
        expected_version=updated.version,
        suggestion_settings=SuggestionSettingsPatch(max_tags=10),
    )
    stored = content.get_suggestion_settings(user)
    assert stored.max_tags == 10
    assert stored.tag_min_similarity == 0.40

    other = UserId(uuid4())
    assert content.get_suggestion_settings(other) == DEFAULT_SUGGESTION_SETTINGS

    for patch in (
        SuggestionSettingsPatch(max_tags=3),
        SuggestionSettingsPatch(max_decks=9),
        SuggestionSettingsPatch(tag_min_similarity=0.19),
        SuggestionSettingsPatch(deck_min_similarity=1.01),
    ):
        with pytest.raises(InvalidSettings):
            content.update_settings(
                user,
                expected_version=partial.version,
                suggestion_settings=patch,
            )


def test_rating_keys_default_and_update(content: ContentService, user: UserId) -> None:
    assert content.get_rating_keys(user) == {1: "1", 2: "2", 3: "3", 4: "4"}

    settings = content.get_settings(user)
    content.update_settings(
        user,
        expected_version=settings.version,
        rating_keys={1: "A", 2: "s", 3: "d", 4: "f"},
    )
    assert content.get_rating_keys(user) == {1: "a", 2: "s", 3: "d", 4: "f"}

    settings = content.get_settings(user)
    with pytest.raises(InvalidSettings):
        content.update_settings(
            user,
            expected_version=settings.version,
            rating_keys={1: "a", 2: "a", 3: "d", 4: "f"},
        )
    with pytest.raises(InvalidSettings):
        content.update_settings(
            user,
            expected_version=settings.version,
            rating_keys={1: "a", 2: "s", 3: "d", 4: " "},
        )
    with pytest.raises(InvalidSettings):
        content.update_settings(
            user,
            expected_version=settings.version,
            rating_keys={1: "ab", 2: "s", 3: "d", 4: "f"},
        )
    with pytest.raises(InvalidSettings):
        content.update_settings(
            user,
            expected_version=settings.version,
            rating_keys={1: "a", 2: "s", 3: "d"},
        )
    assert content.get_rating_keys(user) == {1: "a", 2: "s", 3: "d", 4: "f"}


def test_groups_dynamic_and_snapshot(content: ContentService, user: UserId) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    dynamic = content.create_group(
        user,
        name="Hard deck",
        kind="dynamic",
        filter_json={"schema_version": 1, "deck_ids": [str(_deck_id(content, user))]},
        retention_override=0.8,
    )
    assert dynamic.filter_schema_version == 1
    assert dynamic.retention_override == pytest.approx(0.8)

    snapshot = content.create_group(
        user,
        name="Selection",
        kind="snapshot",
        filter_json={"schema_version": 1},
    )
    with_members = content.set_group_members(user, snapshot.id, [card_id])
    assert with_members.member_card_ids == (CardId(card_id),)
    with pytest.raises(InvalidGroup):
        content.set_group_members(user, dynamic.id, [card_id])
    with pytest.raises(CardDefinitionNotFound):
        content.set_group_members(user, snapshot.id, [uuid4()])

    content.update_group(
        user,
        snapshot.id,
        retention_override=0.75,
        change_retention=True,
    )
    assert content.get_group(user, snapshot.id).retention_override == pytest.approx(0.75)

    content.delete_group(user, snapshot.id)
    with pytest.raises(GroupNotFound):
        content.get_group(user, snapshot.id)


def test_weight_profiles(content: ContentService, user: UserId) -> None:
    deck_id = _deck_id(content, user)
    profile = content.create_weight_profile(
        user,
        name="Exam weights",
        weights={deck_id: 750},
    )
    assert profile.weights == {deck_id: 750}

    with pytest.raises(DuplicateName):
        content.create_weight_profile(user, name="exam weights", weights={deck_id: 1})
    with pytest.raises(InvalidWeightProfile):
        content.create_weight_profile(user, name="Bad", weights={deck_id: 1001})
    with pytest.raises(DeckNotFound):
        content.create_weight_profile(user, name="Bad deck", weights={uuid4(): 10})

    updated = content.update_weight_profile(
        user,
        profile.id,
        name="Renamed",
        weights={deck_id: 500},
    )
    assert updated.name == "Renamed"
    assert updated.weights == {deck_id: 500}
    content.delete_weight_profile(user, profile.id)
    with pytest.raises(WeightProfileNotFound):
        content.delete_weight_profile(user, profile.id)


def test_notes_cursor_pagination(content: ContentService, user: UserId) -> None:
    for index in range(3):
        _basic(content, user, front=f"Q{index}", back=f"A{index}")
    first = content.list_notes(user, limit=2)
    assert len(first.items) == 2
    assert first.next_cursor is not None
    second = content.list_notes(user, limit=2, cursor=first.next_cursor)
    assert len(second.items) == 1
    assert second.next_cursor is None
    with pytest.raises(InvalidNote):
        content.list_notes(user, cursor=uuid4())


def test_cross_user_isolation(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    other = UserId(uuid4())
    now = datetime.now(UTC)
    with context.session_factory() as session:
        session.execute(
            insert(users).values(
                user_id=other,
                display_name="Other",
                is_local=False,
                created_at=now,
                updated_at=now,
            )
        )
        session.commit()
    content.ensure_defaults(other)
    with pytest.raises(NoteNotFound):
        content.get_note(other, note.note.id)
    with pytest.raises(DeckNotFound):
        content.create_note(
            other,
            CreateNoteCommand(
                note_type_key="basic",
                deck_id=_deck_id(content, user),
                fields={"front": "a", "back": "b"},
            ),
        )
    other_decks = content.list_decks(other)
    assert other_decks
    assert other_decks[0].id != _deck_id(content, user)


def test_preset_default_version_is_zero(content: ContentService, user: UserId) -> None:
    preset = content.list_presets(user)[0]
    assert isinstance(preset, SchedulingPreset)
    assert preset.version == 0


def test_optimizing_a_preset_without_history_is_skipped(
    content: ContentService,
    user: UserId,
) -> None:
    preset = content.list_presets(user)[0]
    outcome = content.optimize_preset(user, preset.id)
    assert outcome.status == "skipped"
    assert outcome.review_count == 0
    assert outcome.reason is not None
    status = content.optimization_overview(user)[0]
    assert status.preset_id == preset.id
    assert status.state == "insufficient"
    assert status.recommended is False


def test_preset_options_round_trip(content: ContentService, user: UserId) -> None:
    preset = content.list_presets(user)[0]
    options = content.get_preset_options(user, preset.id)
    assert options.version == 0
    assert options.leech_threshold == 8
    assert options.bury_new_siblings is False
    assert options.bury_review_siblings is False
    assert options.bury_interday_learning_siblings is False
    assert options.new_cards_ignore_review_limit is True
    assert options.limits_start_from_top is False
    assert options.reschedule_on_change is False
    updated = content.update_preset_options(
        user,
        preset.id,
        expected_version=0,
        leech_threshold=3,
        leech_action="suspend",
        show_timer=True,
        bury_new_siblings=True,
        bury_review_siblings=True,
        bury_interday_learning_siblings=True,
        new_cards_ignore_review_limit=False,
        limits_start_from_top=True,
        reschedule_on_change=True,
    )
    assert updated.version == 1
    assert updated.leech_threshold == 3
    assert updated.leech_action == "suspend"
    assert updated.show_timer is True
    assert updated.bury_new_siblings is True
    assert updated.bury_review_siblings is True
    assert updated.bury_interday_learning_siblings is True
    assert updated.new_cards_ignore_review_limit is False
    assert updated.limits_start_from_top is True
    assert updated.reschedule_on_change is True
    stored = content.get_preset_options(user, preset.id)
    assert stored.version == 1
    assert stored.bury_new_siblings is True
    assert stored.bury_review_siblings is True
    assert stored.bury_interday_learning_siblings is True
    assert stored.new_cards_ignore_review_limit is False
    assert stored.limits_start_from_top is True
    assert stored.reschedule_on_change is True


def test_leech_action_tags_or_suspends_the_card(
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    preset_id = note.cards[0].card.preset_id
    content.update_preset_options(
        user,
        preset_id,
        expected_version=0,
        leech_threshold=1,
        leech_action="tag",
    )
    assert content.apply_leech_action(user, card_id, lapses=1) == "tag"
    assert "leech" in content.get_note(user, note.note.id).note.tags
    assert content.is_card_suspended(user, card_id) is False

    content.update_preset_options(
        user,
        preset_id,
        expected_version=1,
        leech_action="suspend",
    )
    assert content.apply_leech_action(user, card_id, lapses=1) == "suspend"
    assert content.is_card_suspended(user, card_id) is True
    assert card_id in content.suspended_card_ids(user, [card_id])
    content.unsuspend_card(user, card_id)
    assert content.is_card_suspended(user, card_id) is False


def _to_review(
    context: AppContext,
    user: UserId,
    card_id: UUID,
) -> None:
    now = context.clock.now_utc()
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))
        assert card is not None
        reviewed = replace(
            card,
            state=State.REVIEW,
            step=None,
            stability=10.0,
            difficulty=5.0,
            due=now - timedelta(hours=1),
            last_review=now - timedelta(days=10),
            updated_at=now,
            reps=5,
            lapses=0,
        )
        uow.cards.save(user, reviewed, expected_version=card.version)
        uow.commit()


def test_card_flags_round_trip(content: ContentService, user: UserId) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    assert content.get_card_flag(user, card_id) == 0
    assert content.set_card_flag(user, card_id, 3) == 3
    assert content.get_card_flag(user, card_id) == 3
    assert content.set_card_flag(user, card_id, 0) == 0
    assert content.get_card_flag(user, card_id) == 0


def test_bulk_set_card_flags_updates_the_selection(
    content: ContentService,
    user: UserId,
) -> None:
    first = _basic(content, user, front="One")
    second = _basic(content, user, front="Two")
    card_ids = [first.cards[0].card.id, second.cards[0].card.id]

    first_result = content.set_cards_flag(user, [*card_ids, card_ids[0]], 4)
    assert first_result.cards == 2
    assert dict(first_result.changes) == {card_ids[0]: 0, card_ids[1]: 0}
    assert [content.get_card_flag(user, card_id) for card_id in card_ids] == [4, 4]

    second_result = content.set_cards_flag(user, card_ids, 0)
    assert second_result.cards == 2
    assert dict(second_result.changes) == {card_ids[0]: 4, card_ids[1]: 4}
    assert [content.get_card_flag(user, card_id) for card_id in card_ids] == [0, 0]


def test_bulk_card_actions_are_all_or_nothing(
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id

    with pytest.raises(CardNotFound):
        content.set_cards_flag(user, [card_id, uuid4()], 2)
    assert content.get_card_flag(user, card_id) == 0

    with pytest.raises(InvalidCardAction):
        content.set_cards_flag(user, [card_id], 8)


def test_bulk_card_actions_are_user_scoped(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    other = UserId(uuid4())
    now = datetime.now(UTC)
    with context.session_factory() as session:
        session.execute(
            insert(users).values(
                user_id=other,
                display_name="Other",
                is_local=False,
                created_at=now,
                updated_at=now,
            )
        )
        session.commit()
    content.ensure_defaults(other)

    with pytest.raises(CardNotFound):
        content.set_cards_flag(other, [note.cards[0].card.id], 2)
    with pytest.raises(NoteNotFound):
        content.move_notes_to_deck(
            other,
            [note.note.id],
            _deck_id(content, other),
        )
    with pytest.raises(NoteNotFound):
        content.add_tags_to_notes(other, [note.note.id], ["x"])
    with pytest.raises(CardNotFound):
        content.restore_cards_flag(other, [(note.cards[0].card.id, 0)])
    with pytest.raises(NoteNotFound):
        content.restore_notes_deck(
            other,
            [(note.note.id, _deck_id(content, other))],
        )
    with pytest.raises(NoteNotFound):
        content.remove_tags_from_notes(other, [(note.note.id, ["x"])])


def test_bulk_move_notes_to_deck_preserves_content_and_scheduling(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    default_deck = content.list_decks(user)[0]
    target = content.create_deck(
        user,
        name="Target",
        preset_id=default_deck.preset_id,
    )
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic_reversed",
            deck_id=default_deck.id,
            fields={"front": "Q", "back": "A"},
            tags=("keep",),
        ),
    )
    card_ids = [view.card.id for view in note.cards]
    for card_id in card_ids:
        _to_review(context, user, card_id)
    before = content.get_note(user, note.note.id)
    before_cards: dict[UUID, tuple[object, ...]] = {}
    with context.uow_factory() as uow:
        for card_id in card_ids:
            card = uow.cards.get(user, CardId(card_id))
            assert card is not None
            before_cards[card_id] = (
                card.state,
                card.due,
                card.stability,
                card.difficulty,
                card.reps,
                card.lapses,
                card.last_review,
            )

    moved = content.move_notes_to_deck(user, [note.note.id], target.id)
    assert moved.notes == 1
    assert moved.changes == ((note.note.id, default_deck.id),)

    after = content.get_note(user, note.note.id)
    assert after.note.deck_id == target.id
    assert after.note.revision == before.note.revision
    assert after.note.content_hash == before.note.content_hash
    assert after.tags == ("keep",)
    with context.uow_factory() as uow:
        for card_id in card_ids:
            card = uow.cards.get(user, CardId(card_id))
            assert card is not None
            assert card.preset_id == PresetId(target.preset_id)
            assert (
                card.state,
                card.due,
                card.stability,
                card.difficulty,
                card.reps,
                card.lapses,
                card.last_review,
            ) == before_cards[card_id]

    assert content.move_notes_to_deck(user, [note.note.id], target.id).notes == 0


def test_bulk_add_tags_is_additive_and_idempotent(
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user, tags=("keep",))
    before = content.get_note(user, note.note.id)

    added = content.add_tags_to_notes(
        user,
        [note.note.id, note.note.id],
        ["Keep", "New::Child"],
    )
    assert added.notes == 1
    assert added.changes == ((note.note.id, ("new::child",)),)
    after = content.get_note(user, note.note.id)
    assert set(after.tags) == {"keep", "new::child"}
    assert after.note.revision == before.note.revision + 1
    assert after.note.content_hash != before.note.content_hash

    repeated = content.add_tags_to_notes(user, [note.note.id], ["New::Child"])
    assert repeated.notes == 0
    assert repeated.changes == ()
    again = content.get_note(user, note.note.id)
    assert again.note.revision == after.note.revision
    assert set(again.tags) == {"keep", "new::child"}


def test_restore_cards_flag_restores_mixed_prior_flags(
    content: ContentService,
    user: UserId,
) -> None:
    first = _basic(content, user, front="One")
    second = _basic(content, user, front="Two")
    third = _basic(content, user, front="Three")
    card_ids = [
        first.cards[0].card.id,
        second.cards[0].card.id,
        third.cards[0].card.id,
    ]
    content.set_card_flag(user, card_ids[0], 1)
    content.set_card_flag(user, card_ids[1], 3)

    added = content.set_cards_flag(user, card_ids, 4)
    assert added.cards == 3
    assert dict(added.changes) == {
        card_ids[0]: 1,
        card_ids[1]: 3,
        card_ids[2]: 0,
    }

    assert content.restore_cards_flag(user, added.changes) == 3
    assert [content.get_card_flag(user, card_id) for card_id in card_ids] == [
        1,
        3,
        0,
    ]
    assert content.restore_cards_flag(user, added.changes) == 0

    with pytest.raises(CardNotFound):
        content.restore_cards_flag(user, [(card_ids[0], 4), (uuid4(), 0)])
    assert content.get_card_flag(user, card_ids[0]) == 1
    with pytest.raises(InvalidCardAction):
        content.restore_cards_flag(
            user,
            [(card_ids[0], 1), (card_ids[0], 2)],
        )


def test_bulk_flags_skip_cards_already_at_the_target(
    content: ContentService,
    user: UserId,
) -> None:
    first = _basic(content, user, front="One")
    second = _basic(content, user, front="Two")
    card_ids = [first.cards[0].card.id, second.cards[0].card.id]
    content.set_card_flag(user, card_ids[0], 4)

    result = content.set_cards_flag(user, card_ids, 4)
    assert result.cards == 1
    assert result.changes == ((card_ids[1], 0),)
    assert content.get_card_flag(user, card_ids[1]) == 4


def test_restore_notes_deck_returns_notes_to_prior_decks(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    default_deck = content.list_decks(user)[0]
    first_deck = content.create_deck(
        user,
        name="First",
        preset_id=default_deck.preset_id,
    )
    second_deck = content.create_deck(
        user,
        name="Second",
        preset_id=default_deck.preset_id,
    )
    first = _basic(content, user, deck_id=first_deck.id, front="One")
    second = _basic(content, user, deck_id=second_deck.id, front="Two")

    moved = content.move_notes_to_deck(
        user,
        [first.note.id, second.note.id],
        default_deck.id,
    )
    assert moved.notes == 2
    assert dict(moved.changes) == {
        first.note.id: first_deck.id,
        second.note.id: second_deck.id,
    }

    assert content.restore_notes_deck(user, moved.changes) == 2
    with pytest.raises(InvalidNote):
        content.restore_notes_deck(
            user,
            [
                (first.note.id, first_deck.id),
                (first.note.id, second_deck.id),
            ],
        )
    assert content.get_note(user, first.note.id).note.deck_id == first_deck.id
    assert content.get_note(user, second.note.id).note.deck_id == second_deck.id
    with context.uow_factory() as uow:
        for note, deck in ((first, first_deck), (second, second_deck)):
            card = uow.cards.get(user, CardId(note.cards[0].card.id))
            assert card is not None
            assert card.preset_id == PresetId(deck.preset_id)

    assert content.restore_notes_deck(user, moved.changes) == 0


def test_restore_notes_deck_rejects_a_deleted_previous_deck(
    content: ContentService,
    user: UserId,
) -> None:
    default_deck = content.list_decks(user)[0]
    old_deck = content.create_deck(
        user,
        name="Old",
        preset_id=default_deck.preset_id,
    )
    note = _basic(content, user, deck_id=old_deck.id)
    moved = content.move_notes_to_deck(user, [note.note.id], default_deck.id)
    content.delete_deck(user, old_deck.id)

    with pytest.raises(DeckNotFound):
        content.restore_notes_deck(user, moved.changes)
    assert content.get_note(user, note.note.id).note.deck_id == default_deck.id


def test_remove_tags_from_notes_reverts_only_the_added_tags(
    content: ContentService,
    user: UserId,
) -> None:
    tagged = _basic(content, user, tags=("keep",), front="Tagged")
    plain = _basic(content, user, tags=(), front="Plain")
    before_tagged = content.get_note(user, tagged.note.id)
    before_plain = content.get_note(user, plain.note.id)

    added = content.add_tags_to_notes(
        user,
        [tagged.note.id, plain.note.id],
        ["new", "extra"],
    )
    assert added.notes == 2
    assert dict(added.changes) == {
        tagged.note.id: ("new", "extra"),
        plain.note.id: ("new", "extra"),
    }
    after_tagged = content.get_note(user, tagged.note.id)
    assert after_tagged.note.revision == before_tagged.note.revision + 1

    assert content.remove_tags_from_notes(user, added.changes) == 2
    reverted_tagged = content.get_note(user, tagged.note.id)
    reverted_plain = content.get_note(user, plain.note.id)
    assert set(reverted_tagged.tags) == {"keep"}
    assert set(reverted_plain.tags) == set()
    assert reverted_tagged.note.content_hash == before_tagged.note.content_hash
    assert reverted_plain.note.content_hash == before_plain.note.content_hash
    # Revisions are monotonic: undo does not restore the old revision.
    assert reverted_tagged.note.revision > after_tagged.note.revision

    assert content.remove_tags_from_notes(user, added.changes) == 0

    marked = content.add_tags_to_notes(user, [plain.note.id], ["marked"])
    assert marked.changes == ((plain.note.id, ("marked",)),)
    assert content.remove_tags_from_notes(user, marked.changes) == 1
    assert "marked" not in content.get_note(user, plain.note.id).tags


def test_bury_card_and_note_until_next_day(
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    content.bury_card(user, card_id)
    assert content.card_burial_until(user, card_id) is not None
    assert card_id in content.buried_card_ids(user, [card_id])
    settings = content.get_settings(user)
    today = settings.calendar.study_day(content._clock.now_utc())
    expected = settings.calendar.add_days(today, 1).value.isoformat()
    assert content.card_burial_until(user, card_id) == expected

    content.unbury_card(user, card_id)
    assert content.card_burial_until(user, card_id) is None
    assert content.buried_card_ids(user, [card_id]) == set()

    content.bury_note(user, note.note.id)
    assert card_id in content.buried_card_ids(user, [card_id])


def test_suspend_note_covers_every_card(
    content: ContentService,
    user: UserId,
) -> None:
    deck_id = _deck_id(content, user)
    note = content.create_note(
        user,
        CreateNoteCommand(
            note_type_key="basic_reversed",
            deck_id=deck_id,
            fields={"front": "Q", "back": "A"},
        ),
    )
    card_ids = [view.card.id for view in note.cards]
    assert len(card_ids) == 2
    content.suspend_note(user, note.note.id)
    assert content.suspended_card_ids(user, card_ids) == set(card_ids)
    content.unsuspend_note(user, note.note.id)
    assert content.suspended_card_ids(user, card_ids) == set()


def test_reset_card_returns_to_new(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    _to_review(context, user, card_id)
    content.reset_card(user, card_id)
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))
    assert card is not None
    assert card.state is State.NEW
    assert card.reps == 0
    assert card.stability is None and card.difficulty is None
    assert card.last_review is None


def test_reschedule_postpones_an_overdue_card(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    _to_review(context, user, card_id)
    due, outcome, count = content.reschedule_card(user, card_id, days=3)
    settings = content.get_settings(user)
    now = context.clock.now_utc()
    expected_day = settings.calendar.add_days(settings.calendar.study_day(now), 3)
    assert outcome == "postponed"
    assert count == 1
    assert settings.calendar.study_day(due) == expected_day


def test_reschedule_advances_a_future_card(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    _to_review(context, user, card_id)
    content.reschedule_card(user, card_id, days=10)
    due, outcome, count = content.reschedule_card(user, card_id, days=3)
    settings = content.get_settings(user)
    now = context.clock.now_utc()
    expected_day = settings.calendar.add_days(settings.calendar.study_day(now), 3)
    assert outcome == "advanced"
    assert count == 1
    assert settings.calendar.study_day(due) == expected_day


def test_reschedule_to_the_same_day_is_unchanged(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    _to_review(context, user, card_id)
    content.reschedule_card(user, card_id, days=5)
    _, outcome, count = content.reschedule_card(user, card_id, days=5)
    assert outcome == "unchanged"
    assert count == 1


def test_reschedule_keeps_a_learning_instant_on_the_same_study_day(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    now = context.clock.now_utc()
    settings = content.get_settings(user)
    today = settings.calendar.study_day(now)
    learning_due = settings.calendar.day_start(today) + timedelta(hours=1)
    with context.uow_factory() as uow:
        card = uow.cards.get(user, CardId(card_id))
        assert card is not None
        learning = replace(
            card,
            state=State.LEARNING,
            due=learning_due,
            step=0,
            stability=1.0,
            difficulty=5.0,
            last_review=now - timedelta(minutes=5),
            reps=1,
            lapses=0,
            updated_at=now,
        )
        uow.cards.save(user, learning, expected_version=card.version)
        uow.commit()

    due, outcome, count = content.reschedule_card(user, card_id, days=0)
    assert outcome == "unchanged"
    assert due == learning_due
    assert count == 0

    due, outcome, count = content.reschedule_card(user, card_id, days=1)
    assert outcome == "postponed"
    assert count == 1
    assert settings.calendar.study_day(due) == settings.calendar.add_days(today, 1)


def test_reschedule_rejects_a_past_target(
    context: AppContext,
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    _to_review(context, user, card_id)
    with pytest.raises(InvalidCardAction):
        content.reschedule_card(user, card_id, due_date="2000-01-01")


def test_reschedule_rejects_a_new_card(
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    with pytest.raises(InvalidCardAction):
        content.reschedule_card(user, card_id, days=1)


def test_marked_tag_toggles(
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user, tags=("keep",))
    noted_id = note.note.id
    assert content.set_note_marked(user, noted_id, marked=True) == ("keep", "marked")
    assert content.get_note(user, noted_id).note.tags == ("keep", "marked")
    assert content.set_note_marked(user, noted_id, marked=False) == ("keep",)
    assert content.get_note(user, noted_id).note.tags == ("keep",)


def test_card_retention_override_round_trip(
    content: ContentService,
    user: UserId,
) -> None:
    note = _basic(content, user)
    card_id = note.cards[0].card.id
    inherited = content.resolve_card_retention(user, card_id)
    assert inherited.source == "preset"

    overridden = content.set_card_retention(user, card_id, 0.88)
    assert overridden.source == "card"
    assert abs(overridden.retention - 0.88) < 1e-9

    cleared = content.set_card_retention(user, card_id, None)
    assert cleared.source == "preset"
    assert abs(cleared.retention - inherited.retention) < 1e-9

    with pytest.raises(InvalidCardAction):
        content.set_card_retention(user, card_id, 0.98)
    with pytest.raises(InvalidCardAction):
        content.set_card_retention(user, card_id, 0.79)


def test_retention_options_are_configurable(
    content: ContentService,
    user: UserId,
) -> None:
    assert content.get_retention_options(user) == (0.80, 0.85, 0.90, 0.95, 0.97)
    settings = content.get_settings(user)
    content.update_settings(
        user,
        expected_version=settings.version,
        retention_options=[0.90, 0.80, 0.85],
    )
    assert content.get_retention_options(user) == (0.80, 0.85, 0.90)

    current = content.get_settings(user)
    with pytest.raises(InvalidSettings):
        content.update_settings(
            user,
            expected_version=current.version,
            retention_options=[0.80, 0.80],
        )
    with pytest.raises(InvalidSettings):
        content.update_settings(
            user,
            expected_version=current.version,
            retention_options=[0.80, 0.98],
        )
    with pytest.raises(InvalidSettings):
        content.update_settings(
            user,
            expected_version=current.version,
            retention_options=[],
        )
