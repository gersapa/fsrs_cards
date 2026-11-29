"""Built-in note types.

Built-ins are shared rows (``note_types.user_id`` is NULL); each user's rename,
LaTeX options, hidden flag, and (for Multiple Choice) multi-answer preference
live in ``note_type_user_prefs``. Editing a built-in's fields or templates
materializes a user-owned copy and moves that user's notes to it. This module is
the canonical source for the seeded rows.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any
from uuid import UUID

NOTE_TYPE_SCHEMA_VERSION = 1
FIELDS_SCHEMA_VERSION = 1

BASIC_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000001")
BASIC_REVERSED_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000002")
CLOZE_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000003")
MULTIPLE_CHOICE_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000004")
BASIC_OPTIONAL_REVERSED_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000005")
BASIC_TYPE_IN_ANSWER_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000006")
IMAGE_OCCLUSION_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000007")
UWORLD_QBANK_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000008")
BASIC_USER_AI_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-000000000009")
UWORLD_TESTS_NOTE_TYPE_ID = UUID("00000000-0000-4000-8000-00000000000a")

BASIC_FORWARD_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001101")
BASIC_REVERSED_FORWARD_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001201")
BASIC_REVERSED_REVERSE_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001202")
CLOZE_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001301")
MULTIPLE_CHOICE_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001401")
BASIC_OPTIONAL_REVERSED_FORWARD_TEMPLATE_ID = UUID(
    "00000000-0000-4000-8000-000000001501"
)
BASIC_OPTIONAL_REVERSED_REVERSE_TEMPLATE_ID = UUID(
    "00000000-0000-4000-8000-000000001502"
)
BASIC_TYPE_IN_ANSWER_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001601")
IMAGE_OCCLUSION_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001701")
UWORLD_QBANK_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001801")
BASIC_USER_AI_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000001901")
UWORLD_TESTS_TEMPLATE_ID = UUID("00000000-0000-4000-8000-000000002001")

# The stock Basic back repeats the question side and then the answer. The UI
# never adds the front itself: templates that want it opt in with FrontSide.
# Every stock back ends with the note's source, separated by a blank line.
BASIC_BACK_TEMPLATE = "{{FrontSide}}\n\n<hr id=answer>\n\n{{back}}\n\n{{source}}"
BASIC_REVERSE_BACK_TEMPLATE = (
    "{{FrontSide}}\n\n<hr id=answer>\n\n{{front}}\n\n{{source}}"
)
BASIC_USER_AI_BACK_TEMPLATE = (
    "{{FrontSide}}\n\n\n<hr id=answer>\n\n"
    "{{back}}\n{{User Note}}\n{{AI Note}}\n\n{{source}}"
)

SOURCE_FIELD = "source"

CLOZE_PATTERN = re.compile(
    r"\{\{c(\d+)::(.+?)(?:::(.+?))?\}\}",
    re.DOTALL,
)

DEFAULT_LATEX_HEADER = (
    "\\documentclass[12pt]{article}\n"
    "\\special{papersize=3in,5in}\n"
    "\\usepackage[utf8]{inputenc}\n"
    "\\usepackage{amssymb,amsmath}\n"
    "\\pagestyle{empty}\n"
    "\\setlength{\\parindent}{0in}\n"
    "\\begin{document}"
)
DEFAULT_LATEX_FOOTER = "\\end{document}"

# Fields that switch a card on when they hold text. The template carries the
# name in ``render["requires_field"]``.
OPTIONAL_REVERSE_FIELD = "add_reverse"

# Anki's stock Cloze answer appends this second field below the revealed text.
# The template carries the name in ``render["extra_field"]``.
CLOZE_BACK_EXTRA_FIELD = "back_extra"


@dataclass(frozen=True, slots=True)
class BuiltinField:
    name: str
    field_type: str
    required: bool
    description: str | None = None
    font_name: str | None = None
    font_size: int | None = None
    html_editor: bool = False
    rtl: bool = False
    collapsed: bool = False
    exclude_from_search: bool = False


# The field editor's default typeface for the promoted user-owned copies.
UI_FIELD_FONT: dict[str, Any] = {"font_name": "Segoe UI", "font_size": 13}


def _ui_field(
    name: str,
    field_type: str,
    required: bool,
    **overrides: Any,
) -> BuiltinField:
    return BuiltinField(
        name,
        field_type,
        required,
        **UI_FIELD_FONT,
        **overrides,
    )


@dataclass(frozen=True, slots=True)
class BuiltinTemplate:
    id: UUID
    key: str
    name: str
    ordinal: int
    render: dict[str, Any]


@dataclass(frozen=True, slots=True)
class BuiltinNoteType:
    id: UUID
    key: str
    name: str
    fields: tuple[BuiltinField, ...]
    templates: tuple[BuiltinTemplate, ...]
    latex_header: str = DEFAULT_LATEX_HEADER
    latex_footer: str = DEFAULT_LATEX_FOOTER
    latex_svg: bool = False
    allows_multiple_correct: bool = False
    quick_add: bool = False
    sort_field_ordinal: int = 0


UWORLD_QBANK_FRONT_TEMPLATE = """<div class="c-muted align-right">{{#source}}<strong>{{source}}</strong>{{/source}}{{#source}}{{#question_id}}. {{/question_id}}{{/source}}{{#question_id}}Question ID {{question_id}}{{/question_id}}</div>

{{front}}

{{#stem_media}}{{stem_media}}{{/stem_media}}

{{choices}}"""

UWORLD_QBANK_BACK_TEMPLATE = """{{FrontSide}}

**Correct answer(s):** {{correct_answers}}

---

{{#explanation}}<div class="hl-blue"><strong>Explanation</strong></div>

{{explanation}}{{/explanation}}

{{#explanation_media}}{{explanation_media}}{{/explanation_media}}

{{#user_notes}}<h2>Note:</h2>

{{user_notes}}{{/user_notes}}

{{#agent_notes}}<h2>AI Note:</h2>

{{agent_notes}}{{/agent_notes}}
{{#Tags}}
<dl>
  <dt>Subject:</dt><dd>{{tag:uworld::subject}}</dd>
  <dt>System:</dt><dd>{{tag:uworld::system}}</dd>
  <dt>Topic:</dt><dd>{{tag:uworld::topic}}</dd>
</dl>
{{/Tags}}

{{source}}"""

UWORLD_QBANK_CSS = """/* UWorld QBank card - front + back layout pass (2026-11-20). */

.c-muted.align-right {
  margin: 0 0 20px;
  font-size: 0.78em;
  line-height: 1.4;
  letter-spacing: 0.01em;
}

.c-muted.align-right strong {
  color: var(--text-secondary);
  font-weight: 600;
}

p {
  margin: 0 0 12px;
  line-height: 1.6;
}

p:last-child {
  margin-bottom: 0;
}

img,
video,
audio {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 28px 0;
  border-radius: 8px;
}

[data-segment-kind="text"] {
  max-width: 80ch;
  margin-inline: auto;
}

/* Only the app-generated choice list, not Markdown lists in the stem or explanation. */
ul:has(> li > [data-choice-letter]) {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-width: 80ch;
  margin: 14px auto 0;
  padding: 0;
  list-style: none;
}

ul:has(> li > [data-choice-letter]) > li {
  overflow: hidden;
  border-radius: 8px;
}

ul:has(> li > [data-choice-letter]) > li > [data-choice-letter] {
  padding: 8px 10px;
}

ul:has(> li > [data-choice-letter]) + [data-segment-kind="text"] {
  margin-top: 14px;
}

[data-testid="correct-answers"] {
  font-weight: 700;
  color: var(--success);
}

h2 {
  margin: 24px 0 8px;
  font-size: 1em;
  font-weight: 700;
  letter-spacing: 0.01em;
}

h3 {
  margin: 14px 0 6px;
  font-size: 0.95em;
  font-weight: 600;
}

hr:first-child {
  margin-top: 48px;
}

hr {
  margin: 48px 0 24px;
  border: 0;
  border-top: 1px solid var(--border);
}

div.hl-blue:has(> strong) {
  display: inline-block;
  margin: 0 0 20px;
  padding: 4px 12px;
  color: var(--accent-text);
  font-size: 0.8em;
  font-weight: 700;
  letter-spacing: 0.08em;
  line-height: 1.2;
  text-transform: uppercase;
  border-radius: 999px;
}

dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 2px 10px;
  margin: 20px 0 0;
}

dt {
  font-weight: 600;
  color: var(--text-secondary);
  text-align: right;
}

dd {
  margin: 0;
}

table {
  width: auto;
  max-width: 80ch;
  margin: 28px auto;
  table-layout: auto;
  border-collapse: collapse;
  font-size: 0.92em;
}

th,
td {
  padding: 6px 8px;
  border: 1px solid var(--border);
  text-align: left;
  vertical-align: top;
  overflow-wrap: anywhere;
}

th {
  font-weight: 600;
  background: var(--surface-2);
}

blockquote {
  margin: 12px 0;
  padding: 8px 12px;
  color: var(--text-secondary);
  border-left: 3px solid var(--border-strong);
}"""


UWORLD_TESTS_FRONT_TEMPLATE = """{{question_id}}
{{front}}
{{stem_media}}
{{choices}}"""

UWORLD_TESTS_BACK_TEMPLATE = """{{question_id}}
{{front}}
{{stem_media}}
{{choices}}
Correct answer(s): {{correct_answers}}
Explanation:
{{explanation}}
{{explanation_media}}
{{user_notes}}
{{agent_notes}}
{{question_id}}

{{source}}"""


BUILTIN_NOTE_TYPES: tuple[BuiltinNoteType, ...] = (
    BuiltinNoteType(
        id=BASIC_NOTE_TYPE_ID,
        key="basic",
        name="Basic",
        quick_add=True,
        fields=(
            _ui_field("front", "text", True),
            _ui_field("back", "text", False),
            _ui_field("source", "text", False),
        ),
        templates=(
            BuiltinTemplate(
                id=BASIC_FORWARD_TEMPLATE_ID,
                key="basic_forward",
                name="Forward",
                ordinal=0,
                render={"kind": "basic", "question": "{{front}}", "answer": BASIC_BACK_TEMPLATE},
            ),
        ),
    ),
    BuiltinNoteType(
        id=BASIC_REVERSED_NOTE_TYPE_ID,
        key="basic_reversed",
        name="Basic + Reversed",
        fields=(
            BuiltinField("front", "text", True),
            BuiltinField("back", "text", False),
            BuiltinField(SOURCE_FIELD, "text", False),
        ),
        templates=(
            BuiltinTemplate(
                id=BASIC_REVERSED_FORWARD_TEMPLATE_ID,
                key="basic_forward",
                name="Forward",
                ordinal=0,
                render={"kind": "basic", "question": "{{front}}", "answer": BASIC_BACK_TEMPLATE},
            ),
            BuiltinTemplate(
                id=BASIC_REVERSED_REVERSE_TEMPLATE_ID,
                key="basic_reverse",
                name="Reverse",
                ordinal=1,
                render={"kind": "basic", "question": "{{back}}", "answer": BASIC_REVERSE_BACK_TEMPLATE},
            ),
        ),
    ),
    BuiltinNoteType(
        id=BASIC_OPTIONAL_REVERSED_NOTE_TYPE_ID,
        key="basic_optional_reversed",
        name="Basic (optional reversed card)",
        fields=(
            BuiltinField("front", "text", True),
            BuiltinField("back", "text", False),
            BuiltinField(SOURCE_FIELD, "text", False),
            BuiltinField(OPTIONAL_REVERSE_FIELD, "text", False),
        ),
        templates=(
            BuiltinTemplate(
                id=BASIC_OPTIONAL_REVERSED_FORWARD_TEMPLATE_ID,
                key="basic_forward",
                name="Forward",
                ordinal=0,
                render={"kind": "basic", "question": "{{front}}", "answer": BASIC_BACK_TEMPLATE},
            ),
            BuiltinTemplate(
                id=BASIC_OPTIONAL_REVERSED_REVERSE_TEMPLATE_ID,
                key="basic_reverse",
                name="Reverse",
                ordinal=1,
                render={
                    "kind": "basic",
                    "question": "{{back}}",
                    "answer": BASIC_REVERSE_BACK_TEMPLATE,
                    "requires_field": OPTIONAL_REVERSE_FIELD,
                },
            ),
        ),
    ),
    BuiltinNoteType(
        id=BASIC_TYPE_IN_ANSWER_NOTE_TYPE_ID,
        key="basic_type_in_answer",
        name="Basic (type in the answer)",
        fields=(
            BuiltinField("front", "text", True),
            BuiltinField("back", "text", False),
            BuiltinField(SOURCE_FIELD, "text", False),
        ),
        templates=(
            BuiltinTemplate(
                id=BASIC_TYPE_IN_ANSWER_TEMPLATE_ID,
                key="basic_type_answer",
                name="Type Answer",
                ordinal=0,
                render={
                    "kind": "basic",
                    "question": "{{front}}",
                    "answer": BASIC_BACK_TEMPLATE,
                    "answer_mode": "typed",
                },
            ),
        ),
    ),
    BuiltinNoteType(
        id=CLOZE_NOTE_TYPE_ID,
        key="cloze",
        name="Cloze",
        quick_add=True,
        fields=(
            BuiltinField("text", "text", True),
            BuiltinField(CLOZE_BACK_EXTRA_FIELD, "text", False),
            BuiltinField(SOURCE_FIELD, "text", False),
        ),
        templates=(
            BuiltinTemplate(
                id=CLOZE_TEMPLATE_ID,
                key="cloze",
                name="Cloze",
                ordinal=0,
                render={
                    "kind": "cloze",
                    "field": "text",
                    "extra_field": CLOZE_BACK_EXTRA_FIELD,
                },
            ),
        ),
    ),
    BuiltinNoteType(
        id=MULTIPLE_CHOICE_NOTE_TYPE_ID,
        key="multiple_choice",
        name="Multiple Choice",
        fields=(
            _ui_field("front", "text", True),
            _ui_field("choice_1", "text", True),
            _ui_field("choice_2", "text", True),
            _ui_field("choice_3", "text", False),
            _ui_field("choice_4", "text", False),
            _ui_field("choice_5", "text", False),
            _ui_field("choice_6", "text", False),
            _ui_field(
                "correct",
                "text",
                False,
                collapsed=True,
                exclude_from_search=True,
            ),
            _ui_field("explanation", "text", False),
            _ui_field(SOURCE_FIELD, "text", False),
        ),
        templates=(
            BuiltinTemplate(
                id=MULTIPLE_CHOICE_TEMPLATE_ID,
                key="mc_single",
                name="Multiple Choice",
                ordinal=0,
                render={
                    "kind": "multiple_choice",
                    "question": "{{front}}\n{{choices}}",
                    "answer": (
                        "{{front}}\n{{choices}}\n"
                        "Correct answer(s): {{correct_answers}}\n{{explanation}}"
                        "\n\n{{source}}"
                    ),
                    "choice_fields": [
                        "choice_1",
                        "choice_2",
                        "choice_3",
                        "choice_4",
                        "choice_5",
                        "choice_6",
                    ],
                    "correct_field": "correct",
                },
            ),
        ),
    ),
    BuiltinNoteType(
        id=IMAGE_OCCLUSION_NOTE_TYPE_ID,
        key="image_occlusion",
        name="Image Occlusion",
        sort_field_ordinal=2,
        fields=(
            BuiltinField("occlusion", "text", True),
            BuiltinField("image", "text", True),
            BuiltinField("header", "text", False),
            BuiltinField("back_extra", "text", False),
            BuiltinField("comments", "text", False),
            BuiltinField(SOURCE_FIELD, "text", False),
        ),
        templates=(
            BuiltinTemplate(
                id=IMAGE_OCCLUSION_TEMPLATE_ID,
                key="occlusion",
                name="Image Occlusion",
                ordinal=0,
                render={
                    "kind": "image_occlusion",
                    "field": "occlusion",
                    "image_field": "image",
                    "header_field": "header",
                    "extra_field": "back_extra",
                },
            ),
        ),
    ),
    BuiltinNoteType(
        id=UWORLD_QBANK_NOTE_TYPE_ID,
        key="uworld_qbank",
        name="Uworld Qbank",
        fields=(
            _ui_field("front", "text", True),
            _ui_field("stem_media", "text", False),
            _ui_field("choice_1", "text", True),
            _ui_field("choice_2", "text", True),
            _ui_field("choice_3", "text", False),
            _ui_field("choice_4", "text", False),
            _ui_field("choice_5", "text", False),
            _ui_field("choice_6", "text", False),
            _ui_field(
                "correct",
                "text",
                False,
                collapsed=True,
                exclude_from_search=True,
            ),
            _ui_field("explanation", "text", False),
            _ui_field("explanation_media", "text", False),
            _ui_field("user_notes", "text", False),
            _ui_field("agent_notes", "text", False),
            _ui_field("source", "text", False),
            _ui_field("question_id", "text", False),
            _ui_field("choice_7", "text", False),
            _ui_field("choice_8", "text", False),
            _ui_field("choice_9", "text", False),
            _ui_field("choice_10", "text", False),
            _ui_field("choice_11", "text", False),
            _ui_field("choice_12", "text", False),
        ),
        templates=(
            BuiltinTemplate(
                id=UWORLD_QBANK_TEMPLATE_ID,
                key="mc_single",
                name="Multiple Choice",
                ordinal=0,
                render={
                    "kind": "multiple_choice",
                    "question": UWORLD_QBANK_FRONT_TEMPLATE,
                    "answer": UWORLD_QBANK_BACK_TEMPLATE,
                    "css": UWORLD_QBANK_CSS,
                    "choice_fields": [
                        "choice_1",
                        "choice_2",
                        "choice_3",
                        "choice_4",
                        "choice_5",
                        "choice_6",
                        "choice_7",
                        "choice_8",
                        "choice_9",
                        "choice_10",
                        "choice_11",
                        "choice_12",
                    ],
                    "correct_field": "correct",
                },
            ),
        ),
    ),
    BuiltinNoteType(
        id=BASIC_USER_AI_NOTE_TYPE_ID,
        key="basic_user_ai_note",
        name="Basic with user and AI note field",
        fields=(
            _ui_field("front", "text", True),
            _ui_field("back", "text", False),
            _ui_field("source", "text", False),
            _ui_field("User Note", "text", False),
            _ui_field("AI Note", "text", False),
        ),
        templates=(
            BuiltinTemplate(
                id=BASIC_USER_AI_TEMPLATE_ID,
                key="basic_forward",
                name="Forward",
                ordinal=0,
                render={
                    "kind": "basic",
                    "question": "{{front}}",
                    "answer": BASIC_USER_AI_BACK_TEMPLATE,
                },
            ),
        ),
    ),
    BuiltinNoteType(
        id=UWORLD_TESTS_NOTE_TYPE_ID,
        key="uworld_tests",
        name="Uworld Tests",
        fields=(
            _ui_field("front", "text", True),
            _ui_field("stem_media", "text", False),
            _ui_field("choice_1", "text", True),
            _ui_field("choice_2", "text", True),
            _ui_field("choice_3", "text", False),
            _ui_field("choice_4", "text", False),
            _ui_field("choice_5", "text", False),
            _ui_field("choice_6", "text", False),
            _ui_field(
                "correct",
                "text",
                False,
                collapsed=True,
                exclude_from_search=True,
            ),
            _ui_field("explanation", "text", False),
            _ui_field("explanation_media", "text", False),
            _ui_field("user_notes", "text", False),
            _ui_field("agent_notes", "text", False),
            _ui_field("source", "text", False),
            _ui_field("question_id", "text", False),
            _ui_field("choice_7", "text", False),
            _ui_field("choice_8", "text", False),
            _ui_field("choice_9", "text", False),
            _ui_field("choice_10", "text", False),
            _ui_field("choice_11", "text", False),
            _ui_field("choice_12", "text", False),
        ),
        templates=(
            BuiltinTemplate(
                id=UWORLD_TESTS_TEMPLATE_ID,
                key="mc_single",
                name="Multiple Choice",
                ordinal=0,
                render={
                    "kind": "multiple_choice",
                    "question": UWORLD_TESTS_FRONT_TEMPLATE,
                    "answer": UWORLD_TESTS_BACK_TEMPLATE,
                    "css": "",
                    "choice_fields": [
                        "choice_1",
                        "choice_2",
                        "choice_3",
                        "choice_4",
                        "choice_5",
                        "choice_6",
                        "choice_7",
                        "choice_8",
                        "choice_12",
                    ],
                    "correct_field": "correct",
                },
            ),
        ),
    ),
)

# The four note types that existed before note types became per-user. They keep
# their fixed IDs so migration 0014 can remap existing libraries.
LEGACY_BUILTIN_NOTE_TYPES: tuple[BuiltinNoteType, ...] = BUILTIN_NOTE_TYPES[:4]


def cloze_ordinals(text: str) -> tuple[int, ...]:
    """Return the distinct cloze ordinals in authoring order."""
    return tuple(sorted({int(match.group(1)) for match in CLOZE_PATTERN.finditer(text)}))


def note_type_by_key(key: str) -> BuiltinNoteType | None:
    for note_type in BUILTIN_NOTE_TYPES:
        if note_type.key == key:
            return note_type
    return None


_SLUG = re.compile(r"[^a-z0-9]+")

# `note_types.key` is String(40) and every payload that carries a key caps it
# at 40 characters; the generated key must fit inside that budget.
NOTE_TYPE_KEY_MAX_LENGTH = 40


def custom_note_type_key(name: str, suffix: str) -> str:
    """Build a stable, user-unique key for a cloned note type."""
    suffix = suffix.strip()
    budget = NOTE_TYPE_KEY_MAX_LENGTH - len(suffix) - 1
    if budget < 1:
        return suffix[:NOTE_TYPE_KEY_MAX_LENGTH]
    slug = _SLUG.sub("_", name.strip().lower()).strip("_")[:budget] or "note_type"
    return f"{slug}_{suffix}"[:NOTE_TYPE_KEY_MAX_LENGTH]
