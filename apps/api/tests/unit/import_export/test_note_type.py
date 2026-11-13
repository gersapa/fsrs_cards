"""Portable note type document parsing, decoding, and definition validation."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from uuid import uuid4

import pytest

from fsrs_cards_api.modules.content.errors import InvalidNoteType
from fsrs_cards_api.modules.content.models import (
    CardTemplate,
    NoteType,
    NoteTypeField,
)
from fsrs_cards_api.modules.content.note_type_definition import (
    NoteTypeDefinition,
    NoteTypeTemplateDefinition,
    suffixed_note_type_name,
)
from fsrs_cards_api.modules.content.service import ContentService
from fsrs_cards_api.modules.import_export.errors import (
    ImportValidationError,
    NoteTypeFileTooLarge,
    UnsupportedFormatVersion,
)
from fsrs_cards_api.modules.import_export.note_type import (
    MAX_NOTE_TYPE_DOCUMENT_BYTES,
    NOTE_TYPE_FORMAT,
    NOTE_TYPE_FORMAT_VERSION,
    decode_note_type_document,
    note_type_document,
    parse_note_type_document,
)


def _field(
    name: str,
    ordinal: int,
    *,
    field_type: str = "text",
    required: bool = False,
    **overrides: object,
) -> NoteTypeField:
    return NoteTypeField(
        name=name,
        field_type=field_type,
        required=required,
        ordinal=ordinal,
        **overrides,  # type: ignore[arg-type]
    )


def _template(
    key: str = "forward",
    name: str = "Forward",
    ordinal: int = 0,
    render: dict[str, object] | None = None,
) -> NoteTypeTemplateDefinition:
    return NoteTypeTemplateDefinition(
        key=key,
        name=name,
        ordinal=ordinal,
        render=render
        or {
            "kind": "basic",
            "question": "{{front}}",
            "answer": "{{back}}",
        },
    )


def _definition(
    *,
    name: str = "Custom",
    fields: tuple[NoteTypeField, ...] | None = None,
    templates: tuple[NoteTypeTemplateDefinition, ...] | None = None,
    **overrides: object,
) -> NoteTypeDefinition:
    return NoteTypeDefinition(
        name=name,
        fields=(
            fields
            if fields is not None
            else (_field("front", 0), _field("back", 1))
        ),
        templates=templates if templates is not None else (_template(),),
        **overrides,  # type: ignore[arg-type]
    )


def _note_type(**overrides: object) -> NoteType:
    values: dict[str, object] = {
        "id": uuid4(),
        "user_id": None,
        "key": "custom_key",
        "name": "Custom",
        "schema_version": 1,
        "fields": (
            _field(
                "front",
                0,
                required=True,
                description="Prompt",
                font_name="Inter",
                font_size=14,
                rtl=True,
            ),
            _field("back", 1),
        ),
        "templates": (
            CardTemplate(
                id=uuid4(),
                key="forward",
                name="Forward",
                ordinal=0,
                render={
                    "kind": "basic",
                    "question": "{{front}}",
                    "answer": "{{back}}",
                    "css": ".card { color: red; }",
                },
            ),
        ),
        "latex_header": "\\begin{document}",
        "latex_footer": "\\end{document}",
        "latex_svg": True,
        "sort_field_ordinal": 1,
        "allows_multiple_correct": False,
        "quick_add": True,
    }
    values.update(overrides)
    return NoteType(**values)  # type: ignore[arg-type]


def _envelope(note_type: dict[str, object]) -> dict[str, object]:
    return {
        "format": NOTE_TYPE_FORMAT,
        "format_version": NOTE_TYPE_FORMAT_VERSION,
        "exported_at": "2026-11-12T10:00:00+00:00",
        "source": {
            "app": "fsrs-cards",
            "library_schema_version": 41,
            "kind": "custom",
            "key": "custom_key",
        },
        "note_type": note_type,
    }


def _basic_definition() -> dict[str, object]:
    return {
        "name": "Custom",
        "schema_version": 1,
        "latex_header": None,
        "latex_footer": None,
        "latex_svg": False,
        "sort_field_ordinal": 0,
        "allows_multiple_correct": False,
        "quick_add": False,
        "fields": [
            {
                "name": "front",
                "field_type": "text",
                "required": True,
                "ordinal": 0,
            },
            {
                "name": "back",
                "field_type": "text",
                "required": False,
                "ordinal": 1,
            },
        ],
        "templates": [
            {
                "key": "forward",
                "name": "Forward",
                "ordinal": 0,
                "render": {
                    "kind": "basic",
                    "question": "{{front}}",
                    "answer": "{{back}}",
                },
            }
        ],
    }


def test_document_round_trip_preserves_fields_templates_and_options() -> None:
    document = note_type_document(
        _note_type(),
        exported_at=datetime(2026, 11, 12, 10, tzinfo=UTC),
    )
    dumped = document.model_dump()

    assert dumped["format"] == NOTE_TYPE_FORMAT
    assert dumped["format_version"] == NOTE_TYPE_FORMAT_VERSION
    assert dumped["source"]["kind"] == "builtin"
    assert dumped["source"]["key"] == "custom_key"
    assert "note_type_id" not in json.dumps(dumped)
    assert "template_id" not in json.dumps(dumped)

    definition = dumped["note_type"]
    assert definition["name"] == "Custom"
    assert definition["sort_field_ordinal"] == 1
    assert definition["quick_add"] is True
    assert definition["fields"][0]["font_size"] == 14
    assert definition["fields"][0]["rtl"] is True
    assert definition["templates"][0]["render"]["css"] == ".card { color: red; }"

    parsed = decode_note_type_document(
        parse_note_type_document(json.dumps(dumped))
    )
    assert parsed.definition.name == "Custom"
    assert parsed.definition.fields == _note_type().fields
    assert parsed.definition.templates[0].render["css"] == (
        ".card { color: red; }"
    )
    assert parsed.source_kind == "builtin"
    assert parsed.source_key == "custom_key"


def test_custom_source_kind_is_reported() -> None:
    document = note_type_document(
        _note_type(user_id=uuid4()),
        exported_at=datetime(2026, 11, 12, 10, tzinfo=UTC),
    )
    assert document.source.kind == "custom"


def test_wrong_format_and_version_are_rejected() -> None:
    good = _envelope(_basic_definition())
    with pytest.raises(ImportValidationError):
        parse_note_type_document(json.dumps({**good, "format": "other"}))
    with pytest.raises(UnsupportedFormatVersion):
        parse_note_type_document(json.dumps({**good, "format_version": 2}))
    with pytest.raises(ImportValidationError):
        parse_note_type_document("not json")
    with pytest.raises(ImportValidationError):
        parse_note_type_document(json.dumps([]))


def test_oversized_document_is_rejected() -> None:
    with pytest.raises(NoteTypeFileTooLarge):
        parse_note_type_document(
            "x" * (MAX_NOTE_TYPE_DOCUMENT_BYTES + 1)
        )


def test_unknown_keys_warn_and_render_extras_are_preserved() -> None:
    note_type = _basic_definition()
    note_type["unknown"] = True
    template = note_type["templates"][0]  # type: ignore[index]
    template["render"]["future_setting"] = "kept"  # type: ignore[index]
    payload = _envelope(note_type)
    payload["unknown_root"] = 1
    payload["source"]["unknown_source"] = "x"  # type: ignore[index]

    parsed = decode_note_type_document(
        parse_note_type_document(json.dumps(payload))
    )
    messages = "\n".join(parsed.warnings)
    assert "unknown_root" in messages
    assert "unknown_source" in messages
    assert "future_setting" in messages
    assert parsed.definition.templates[0].render["future_setting"] == "kept"


def test_missing_ordinals_default_to_array_index() -> None:
    note_type = _basic_definition()
    del note_type["fields"][0]["ordinal"]  # type: ignore[index]
    del note_type["templates"][0]["ordinal"]  # type: ignore[index]
    parsed = decode_note_type_document(
        parse_note_type_document(json.dumps(_envelope(note_type)))
    )
    assert parsed.definition.fields[0].ordinal == 0
    assert parsed.definition.templates[0].ordinal == 0


def test_suffixed_note_type_name_handles_collisions_and_limits() -> None:
    assert (
        suffixed_note_type_name("Custom", {"custom"}) == "Custom (imported)"
    )
    assert (
        suffixed_note_type_name("Custom", {"custom", "custom (imported)"})
        == "Custom (imported 2)"
    )
    long_name = "x" * 100
    suffixed = suffixed_note_type_name(long_name, {long_name.casefold()})
    assert len(suffixed) == 100
    assert suffixed.endswith(" (imported)")


def test_validate_accepts_a_complete_definition() -> None:
    normalized, warnings = ContentService.validate_note_type_definition(
        _definition()
    )
    assert normalized.name == "Custom"
    assert warnings == ()


def test_validate_rejects_duplicate_field_names() -> None:
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(fields=(_field("front", 0), _field("Front", 1)))
        )


def test_validate_rejects_too_many_fields() -> None:
    fields = tuple(_field(f"field_{index}", index) for index in range(101))
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(fields=fields)
        )


def test_validate_rejects_bad_field_metadata() -> None:
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(fields=(_field("front", 0, field_type="weird"),))
        )
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(fields=(_field("front", 0), _field("back", 0)))
        )
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(sort_field_ordinal=4)
        )
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(fields=(_field("front ", 0),))
        )


def test_validate_rejects_template_key_and_ordinal_problems() -> None:
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(
                templates=(
                    _template(key="same", name="One", ordinal=0),
                    _template(key="same", name="Two", ordinal=1),
                )
            )
        )
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(
                templates=(
                    _template(key="one", name="One", ordinal=0),
                    _template(key="two", name="Two", ordinal=0),
                )
            )
        )


def test_validate_rejects_mixed_kinds() -> None:
    cloze = _template(
        key="cloze",
        name="Cloze",
        ordinal=1,
        render={"kind": "cloze", "field": "front"},
    )
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(templates=(_template(), cloze))
        )


def test_validate_rejects_unknown_tokens_and_typed_answers() -> None:
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(
                templates=(
                    _template(
                        render={
                            "kind": "basic",
                            "question": "{{missing}}",
                            "answer": "",
                        }
                    ),
                )
            )
        )
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(
                fields=(_field("front", 0), _field("choice_1", 1), _field("choice_2", 2), _field("correct", 3)),
                templates=(
                    _template(
                        name="MC",
                        render={
                            "kind": "multiple_choice",
                            "question": "{{front}}",
                            "answer": "{{choices}}",
                            "correct_field": "correct",
                            "answer_mode": "typed",
                        },
                    ),
                ),
            )
        )


def test_validate_accepts_cloze_and_rejects_a_second_template() -> None:
    definition = _definition(
        fields=(_field("text", 0), _field("back_extra", 1)),
        templates=(
            _template(
                key="cloze",
                name="Cloze",
                render={
                    "kind": "cloze",
                    "field": "text",
                    "extra_field": "back_extra",
                },
            ),
        ),
    )
    ContentService.validate_note_type_definition(definition)
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(
                fields=(_field("text", 0),),
                templates=(
                    _template(
                        key="cloze",
                        name="Cloze",
                        ordinal=0,
                        render={"kind": "cloze", "field": "text"},
                    ),
                    _template(key="other", name="Other", ordinal=1),
                ),
            )
        )


def test_validate_accepts_image_occlusion_bindings() -> None:
    definition = _definition(
        fields=(
            _field("occlusion", 0),
            _field("image", 1),
            _field("header", 2),
            _field("back_extra", 3),
        ),
        templates=(
            _template(
                key="occlusion",
                name="Image Occlusion",
                render={
                    "kind": "image_occlusion",
                    "field": "occlusion",
                    "image_field": "image",
                    "header_field": "header",
                    "extra_field": "back_extra",
                },
            ),
        ),
    )
    ContentService.validate_note_type_definition(definition)


def test_validate_multiple_choice_rules() -> None:
    mc_fields = (
        _field("front", 0),
        _field("choice_1", 1),
        _field("choice_2", 2),
        _field("correct", 3),
    )
    mc_template = _template(
        name="Multiple Choice",
        render={
            "kind": "multiple_choice",
            "question": "{{front}}",
            "answer": "{{choices}}\n{{correct_answers}}",
            "correct_field": "correct",
            "choice_fields": ["choice_1", "choice_2"],
        },
    )
    ContentService.validate_note_type_definition(
        _definition(fields=mc_fields, templates=(mc_template,))
    )

    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(
                fields=mc_fields,
                templates=(
                    _template(
                        name="Multiple Choice",
                        render={
                            "kind": "multiple_choice",
                            "question": "{{front}}",
                            "answer": "{{choices}}",
                        },
                    ),
                ),
            )
        )
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(
                fields=mc_fields,
                templates=(
                    _template(
                        name="Multiple Choice",
                        render={
                            "kind": "multiple_choice",
                            "question": "{{correct_answers}}",
                            "answer": "{{choices}}",
                            "correct_field": "correct",
                        },
                    ),
                ),
            )
        )
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(allows_multiple_correct=True)
        )


def test_validate_warns_for_legacy_multiple_choice() -> None:
    definition = _definition(
        fields=(_field("prompt", 0),),
        templates=(
            _template(
                name="Legacy",
                render={
                    "kind": "multiple_choice",
                    "question": "{{prompt}}",
                    "answer": "",
                },
            ),
        ),
    )
    _normalized, warnings = ContentService.validate_note_type_definition(
        definition
    )
    assert any("Legacy option-row" in warning for warning in warnings)


def test_validate_warns_for_stale_choice_marker_and_schema_version() -> None:
    definition = _definition(
        schema_version=2,
        fields=(
            _field("front", 0),
            _field("choice_1", 1),
            _field("choice_2", 2),
            _field("correct", 3),
        ),
        templates=(
            _template(
                name="Multiple Choice",
                render={
                    "kind": "multiple_choice",
                    "question": "{{front}}",
                    "answer": "{{choices}}",
                    "correct_field": "correct",
                    "choice_fields": ["choice_1"],
                },
            ),
        ),
    )
    _normalized, warnings = ContentService.validate_note_type_definition(
        definition
    )
    assert any("stale" in warning for warning in warnings)
    assert any("schema version" in warning for warning in warnings)


def test_validate_rejects_oversized_css() -> None:
    with pytest.raises(InvalidNoteType):
        ContentService.validate_note_type_definition(
            _definition(
                templates=(
                    _template(
                        render={
                            "kind": "basic",
                            "question": "{{front}}",
                            "answer": "",
                            "css": "x" * 20_001,
                        }
                    ),
                )
            )
        )
