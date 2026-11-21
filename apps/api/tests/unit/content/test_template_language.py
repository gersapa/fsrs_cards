"""The Anki-compatible template language: parsing, rendering, and rewriting."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from fsrs_cards_api.modules.content.template_language import (
    Conditional,
    Filter,
    Name,
    RenderRun,
    TemplateSyntaxError,
    parse_template,
    render_template_runs,
    rewrite_template,
    runs_text,
    walk_nodes,
)


def render(
    source: str,
    *,
    fields: dict[str, str] | None = None,
    specials: dict[str, str] | None = None,
    virtual_tokens: frozenset[str] = frozenset(),
    virtual_text: dict[str, str] | None = None,
    front_side=(),
):
    return render_template_runs(
        parse_template(source),
        fields=fields or {},
        specials=specials,
        virtual_tokens=virtual_tokens,
        virtual_text=virtual_text,
        front_side=front_side,
    )


def kinds(runs):
    return [run.kind for run in runs]


def test_fields_and_text_replace_verbatim_without_rescanning() -> None:
    runs = render(
        "Hello {{front}}! {{front}}",
        fields={"front": "{{choices}} <b>world</b>", "choices": "WRONG"},
    )
    assert runs_text(runs) == "Hello {{choices}} <b>world</b>! {{choices}} <b>world</b>"


def test_unknown_names_render_empty() -> None:
    assert runs_text(render("a{{nope}}b")) == "ab"
    assert runs_text(render("a{{cloze:text}}b", fields={"text": "x"})) == "ab"


def test_specials_are_html_escaped() -> None:
    runs = render(
        "{{Tags}}|{{Deck}}|{{Type}}|{{Card}}|{{CardFlag}}|{{CardID}}",
        specials={
            "Tags": "a & b",
            "Deck": "Parent::Child",
            "Type": 'Note "type"',
            "Card": "Forward",
            "CardFlag": "flag2",
            "CardID": "00000000-0000-4000-8000-000000000001",
        },
    )
    assert runs_text(runs) == (
        "a &amp; b|Parent::Child|Note &quot;type&quot;|Forward|flag2|"
        "00000000-0000-4000-8000-000000000001"
    )


def test_front_side_is_empty_on_the_front_and_splices_on_the_back() -> None:
    front = render("Q {{front}}", fields={"front": "question"})
    assert runs_text(render("{{FrontSide}}", front_side=())) == ""
    answer = render(
        "{{FrontSide}}<hr>{{back}}",
        fields={"back": "answer"},
        front_side=front,
    )
    assert runs_text(answer) == "Q question<hr>answer"


def test_front_side_carries_generated_markers() -> None:
    front = render(
        "{{front}}{{choices}}",
        fields={"front": "Q"},
        virtual_tokens=frozenset({"choices"}),
    )
    answer = render("{{FrontSide}}", front_side=front)
    assert kinds(answer) == ["text", "choices"]
    assert runs_text(answer) == "Q"


def test_conditionals_include_and_exclude_sections() -> None:
    source = "{{#extra}}yes {{extra}}{{/extra}}{{^extra}}no extra{{/extra}}"
    assert runs_text(render(source, fields={"extra": "x"})) == "yes x"
    assert runs_text(render(source, fields={"extra": ""})) == "no extra"


def test_conditionals_nest_and_can_test_specials() -> None:
    source = (
        "{{#front}}{{#Tags}}[{{Tags}}]{{/Tags}}{{front}}{{/front}}"
        "{{^Tags}}untagged{{/Tags}}"
    )
    assert (
        runs_text(
            render(
                source,
                fields={"front": "Q"},
                specials={"Tags": "one two"},
            )
        )
        == "[one two]Q"
    )
    assert runs_text(render(source, fields={"front": "Q"}, specials={"Tags": ""})) == (
        "Quntagged"
    )


def test_strict_parsing_reports_unbalanced_sections() -> None:
    with pytest.raises(TemplateSyntaxError, match="no open section"):
        parse_template("{{/front}}", strict=True)
    with pytest.raises(TemplateSyntaxError, match="does not match"):
        parse_template("{{#front}}{{/back}}", strict=True)
    with pytest.raises(TemplateSyntaxError, match="never closed"):
        parse_template("{{#front}}x", strict=True)


def test_lenient_parsing_keeps_partial_sections() -> None:
    runs = render("{{#front}}kept", fields={"front": "x"})
    assert runs_text(runs) == "kept"
    assert runs_text(render("before{{/front}}after")) == "beforeafter"


def test_text_filter_strips_markup() -> None:
    assert (
        runs_text(render("{{text:front}}", fields={"front": "<b>a</b><br>c &amp; d"}))
        == "a\nc &amp; d"
    )


def test_hint_and_type_become_segments() -> None:
    hint = render("{{hint:front}}", fields={"front": "<b>clue</b>"})
    assert kinds(hint) == ["hint"]
    assert hint[0].text == "<b>clue</b>"
    assert runs_text(hint) == ""

    typed = render(
        "{{type:nc:ci:front}}",
        fields={"front": "<i>café</i>"},
    )
    assert kinds(typed) == ["type"]
    assert typed[0].text == "café"
    assert typed[0].modifiers == ("nc", "ci")


def test_furigana_kana_and_kanji() -> None:
    assert (
        runs_text(render("{{furigana:front}}", fields={"front": "日本語[にほんご]"}))
        == "<ruby>日本語<rt>にほんご</rt></ruby>"
    )
    assert (
        runs_text(render("{{kana:front}}", fields={"front": "日本語[にほんご]"}))
        == "にほんご"
    )
    assert (
        runs_text(render("{{kanji:front}}", fields={"front": "日本語[にほんご]"}))
        == "日本語"
    )
    # Anki's space rule: text before a space is not part of the ruby base.
    assert (
        runs_text(render("{{furigana:front}}", fields={"front": "世[よ]の 中[なか]"}))
        == "<ruby>世<rt>よ</rt></ruby>の <ruby>中<rt>なか</rt></ruby>"
    )


def test_virtual_tokens_and_virtual_text() -> None:
    runs = render(
        "x{{choices}}y{{correct_answers}}",
        virtual_tokens=frozenset({"choices", "correct_answers"}),
    )
    assert kinds(runs) == ["text", "choices", "text", "correct_answers"]
    free_recall = render(
        "{{correct_answers}}",
        virtual_text={"correct_answers": "a) one"},
    )
    assert runs_text(free_recall) == "a) one"


def test_strict_filter_validation() -> None:
    with pytest.raises(TemplateSyntaxError, match="not supported yet"):
        parse_template("{{cloze:text}}", strict=True)
    with pytest.raises(TemplateSyntaxError, match="not supported yet"):
        parse_template("{{tts en_US:front}}", strict=True)
    with pytest.raises(TemplateSyntaxError, match="does not take modifiers"):
        parse_template("{{text:nc:front}}", strict=True)
    with pytest.raises(TemplateSyntaxError, match="unknown template filter modifier"):
        parse_template("{{type:zz:front}}", strict=True)


def test_parser_nodes_can_be_walked() -> None:
    nodes = parse_template("{{#a}}{{b}}{{/a}}")
    names = {
        node.name
        for node in walk_nodes(nodes)
        if isinstance(node, (Name, Conditional))
    }
    assert names == {"a", "b"}
    assert any(isinstance(node, Filter) for node in walk_nodes(parse_template("{{text:a}}")))


def test_rewrite_renames_fields_filters_and_conditionals() -> None:
    source = "{{front}}{{text:front}}{{#front}}x{{/front}}{{^front}}y{{/front}}"
    rewritten = rewrite_template(source, rename={"front": "prompt"})
    assert rewritten == (
        "{{prompt}}{{text:prompt}}{{#prompt}}x{{/prompt}}{{^prompt}}y{{/prompt}}"
    )


def test_rewrite_removes_field_tokens_but_keeps_conditional_content() -> None:
    source = "a{{front}}b{{#front}}inner{{/front}}{{hint:front}}c"
    assert rewrite_template(source, removed={"front"}) == "abinnerc"


def test_rewrite_leaves_unknown_tokens_untouched() -> None:
    assert rewrite_template("{{unknown}}", rename={"x": "y"}) == "{{unknown}}"


def test_rewrite_leaves_tag_filters_untouched() -> None:
    source = "{{tag:uworld::system}}{{front}}"
    assert (
        rewrite_template(source, rename={"uworld": "x", "front": "prompt"})
        == "{{tag:uworld::system}}{{prompt}}"
    )


FIXTURES = json.loads(
    (
        Path(__file__).resolve().parents[5]
        / "apps"
        / "workbench"
        / "tests"
        / "fixtures"
        / "templateLanguage.json"
    ).read_text(encoding="utf-8")
)


def _runs_json(runs) -> list[dict]:
    result: list[dict] = []
    for run in runs:
        item: dict = {"kind": run.kind}
        if run.text:
            item["text"] = run.text
        if run.modifiers:
            item["modifiers"] = list(run.modifiers)
        result.append(item)
    return result


@pytest.mark.parametrize("case", FIXTURES["render"], ids=lambda case: case["name"])
def test_shared_render_fixtures(case: dict) -> None:
    runs = render_template_runs(
        parse_template(case["template"]),
        fields=case.get("fields", {}),
        specials=case.get("specials"),
        virtual_tokens=frozenset(case.get("virtual", [])),
        front_side=tuple(
            RenderRun(**run) for run in case.get("frontSide", [])
        ),
    )
    assert _runs_json(runs) == case["runs"]


@pytest.mark.parametrize(
    "case", FIXTURES["errors"], ids=lambda case: case["template"]
)
def test_shared_error_fixtures(case: dict) -> None:
    with pytest.raises(TemplateSyntaxError, match=case["message"]):
        parse_template(case["template"], strict=True)
