"""The Anki-compatible card-template language.

Templates are a sequence of text runs and ``{{…}}`` tokens. A token is one of:

* a note field (``{{front}}``),
* a special field (``{{FrontSide}}``, ``{{Tags}}``, ``{{Type}}``, ``{{Deck}}``,
  ``{{Subdeck}}``, ``{{Card}}``, ``{{CardFlag}}``, ``{{CardID}}``),
* a generated Multiple Choice marker (``{{choices}}``, ``{{correct_answers}}``),
* a conditional section (``{{#Field}}…{{/Field}}``, ``{{^Field}}…{{/Field}}``),
* a filter (``{{text:Field}}``, ``{{hint:Field}}``, ``{{type:Field}}``,
  ``{{furigana:Field}}``, ``{{kana:Field}}``, ``{{kanji:Field}}``,
  ``{{tag:Prefix}}``).

Rendering is deliberately lenient — an unknown name or an unsupported filter emits
nothing — while template editing validates strictly. Text runs are never rescanned, so
a field value containing ``{{choices}}`` cannot inject a marker.
"""

from __future__ import annotations

import html
import re
from collections.abc import Container, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass

from .note_fields import NOTE_FIELD_KINDS, note_field_kind

TOKEN_PATTERN = re.compile(r"\{\{([^{}]+?)\}\}")

SPECIAL_FIELDS = frozenset(
    {
        "FrontSide",
        "Tags",
        "Type",
        "Deck",
        "Subdeck",
        "Card",
        "CardFlag",
        "CardID",
    }
)
VIRTUAL_TOKENS = frozenset({"choices", "correct_answers"})
SUPPORTED_FILTERS = frozenset(
    {"text", "hint", "type", "furigana", "kana", "kanji", "tag"}
)
UNSUPPORTED_FILTERS = frozenset({"cloze", "tts", "tts-voices", "cloze-only"})
TYPE_MODIFIERS = ("nc", "ci")

_BLOCK_BREAK = re.compile(r"<\s*(?:br|/p|/div|/li|/tr)\s*/?\s*>", re.IGNORECASE)
_TAG = re.compile(r"<[^>]+>")
_RUBY = re.compile(r"([^\[\]\s]+)\[([^\[\]]*)\]")

POSITIVE = "#"
NEGATIVE = "^"
CLOSE = "/"


class TemplateSyntaxError(ValueError):
    """A strict-parse failure with the offending token attached."""

    def __init__(self, message: str, *, token: str = "") -> None:
        super().__init__(message)
        self.token = token


@dataclass(frozen=True, slots=True)
class Text:
    text: str


@dataclass(frozen=True, slots=True)
class Name:
    name: str


@dataclass(frozen=True, slots=True)
class Filter:
    name: str
    argument: str
    modifiers: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Conditional:
    name: str
    positive: bool
    children: tuple[Node, ...]


Node = Text | Name | Filter | Conditional


@dataclass(frozen=True, slots=True)
class RenderRun:
    """One rendered piece: text, a note block, a marker, or an interactive run."""

    kind: str
    text: str = ""
    modifiers: tuple[str, ...] = ()


def html_to_text(value: str) -> str:
    """Strip markup the way Anki's ``text:`` filter and empty checks do."""
    text = _BLOCK_BREAK.sub("\n", value)
    text = _TAG.sub("", text)
    return html.unescape(text)


def _escaped(value: str) -> str:
    return html.escape(value, quote=True)


def _parse_expression(inner: str, *, strict: bool, token: str) -> Node:
    # Tag prefixes contain ``::``, so take everything after the first colon
    # instead of splitting the token into filter/modifier segments.
    if ":" in inner:
        head, _, raw_argument = inner.partition(":")
        if head.strip().casefold() == "tag":
            argument = raw_argument.strip()
            if strict and not argument:
                raise TemplateSyntaxError(
                    "the tag: filter needs a tag prefix", token=token
                )
            return Filter("tag", argument, ())
    parts = [part.strip() for part in inner.split(":")]
    head = parts[0].casefold() if parts else ""
    if head.startswith("tts"):
        # ``{{tts en_US:Field}}`` and ``{{tts-voices:}}`` are TTS filters, not
        # fields; strict validation reports them as unsupported.
        if len(parts) < 2:
            return Name(inner)
        name = "tts"
    elif len(parts) >= 2 and (
        head in SUPPORTED_FILTERS or head in UNSUPPORTED_FILTERS
    ):
        name = head
    else:
        return Name(inner)
    argument = parts[-1]
    modifiers = tuple(part.casefold() for part in parts[1:-1] if part)
    if strict:
        if not argument:
            raise TemplateSyntaxError(
                "template filter {{...}} needs a field name", token=token
            )
        if name not in SUPPORTED_FILTERS:
            raise TemplateSyntaxError(
                f"the {name}: filter is not supported yet", token=token
            )
        if name != "type" and modifiers:
            raise TemplateSyntaxError(
                f"the {name}: filter does not take modifiers", token=token
            )
        for modifier in modifiers:
            if modifier not in TYPE_MODIFIERS:
                raise TemplateSyntaxError(
                    f"unknown template filter modifier {modifier!r}", token=token
                )
        if len(set(modifiers)) != len(modifiers):
            raise TemplateSyntaxError(
                "a template filter modifier appears twice", token=token
            )
    return Filter(name, argument, modifiers)


def parse_template(source: str, *, strict: bool = False) -> tuple[Node, ...]:
    """Parse a template into an AST.

    Strict mode raises on unbalanced or mismatched conditionals; lenient mode closes
    whatever is open at the end and drops unmatched close markers.
    """
    root: list[Node] = []
    stack: list[tuple[str, bool, list[Node]]] = [("", True, root)]
    position = 0
    for match in TOKEN_PATTERN.finditer(source):
        prefix = source[position : match.start()]
        if prefix:
            stack[-1][2].append(Text(prefix))
        position = match.end()
        token = match.group(0)
        inner = match.group(1).strip()
        if not inner:
            stack[-1][2].append(Text(token))
            continue
        marker = inner[0]
        if marker in (POSITIVE, NEGATIVE):
            name = inner[1:].strip()
            if strict and not name:
                raise TemplateSyntaxError(
                    "a conditional template section needs a name", token=token
                )
            stack.append((name, marker == POSITIVE, []))
            continue
        if marker == CLOSE:
            name = inner[1:].strip()
            if len(stack) == 1:
                if strict:
                    raise TemplateSyntaxError(
                        f"closing {{{{{CLOSE}{name}}}}} has no open section",
                        token=token,
                    )
                continue
            open_name, positive, children = stack[-1]
            if name != open_name:
                if strict:
                    raise TemplateSyntaxError(
                        f"closing {{{{{CLOSE}{name}}}}} does not match "
                        f"{{{{{POSITIVE if positive else NEGATIVE}{open_name}}}}}",
                        token=token,
                    )
                continue
            stack.pop()
            stack[-1][2].append(
                Conditional(open_name, positive, tuple(children))
            )
            continue
        stack[-1][2].append(_parse_expression(inner, strict=strict, token=token))
    trailing = source[position:]
    if trailing:
        stack[-1][2].append(Text(trailing))
    if len(stack) > 1:
        if strict:
            name, positive, _children = stack[-1]
            marker = POSITIVE if positive else NEGATIVE
            raise TemplateSyntaxError(
                f"conditional {{{{{marker}{name}}}}} is never closed",
                token=f"{{{{{marker}{name}}}}}",
            )
        while len(stack) > 1:
            name, positive, children = stack.pop()
            stack[-1][2].append(Conditional(name, positive, tuple(children)))
    return tuple(root)


def walk_nodes(nodes: Iterable[Node]) -> Iterator[Node]:
    for node in nodes:
        yield node
        if isinstance(node, Conditional):
            yield from walk_nodes(node.children)


def _resolve_raw(
    name: str,
    *,
    fields: Mapping[str, str],
    specials: Mapping[str, str] | None,
) -> str | None:
    if name in fields:
        return fields[name]
    if specials is not None and name in specials:
        return specials[name]
    return None


def _truthy(
    name: str,
    *,
    fields: Mapping[str, str],
    specials: Mapping[str, str] | None,
    front_side: Sequence[RenderRun],
) -> bool:
    if name == "FrontSide":
        return bool(front_side)
    raw = _resolve_raw(name, fields=fields, specials=specials)
    if raw is None:
        return False
    return bool(html_to_text(raw).strip())


def _ruby_text(value: str) -> str:
    last = 0
    parts: list[str] = []
    for match in _RUBY.finditer(value):
        if match.start() > last:
            parts.append(_escaped(value[last : match.start()]))
        base = match.group(1)
        reading = match.group(2).strip()
        if reading:
            parts.append(
                f"<ruby>{_escaped(base)}<rt>{_escaped(reading)}</rt></ruby>"
            )
        else:
            parts.append(_escaped(base))
        last = match.end()
    parts.append(_escaped(value[last:]))
    return "".join(parts)


def _kana_text(value: str) -> str:
    last = 0
    parts: list[str] = []
    for match in _RUBY.finditer(value):
        if match.start() > last:
            parts.append(_escaped(value[last : match.start()]))
        reading = match.group(2).strip()
        parts.append(_escaped(reading or match.group(1)))
        last = match.end()
    parts.append(_escaped(value[last:]))
    return "".join(parts)


def _kanji_text(value: str) -> str:
    last = 0
    parts: list[str] = []
    for match in _RUBY.finditer(value):
        if match.start() > last:
            parts.append(_escaped(value[last : match.start()]))
        parts.append(_escaped(match.group(1)))
        last = match.end()
    parts.append(_escaped(value[last:]))
    return "".join(parts)


_TAG_SEPARATOR = re.compile(r"[-_]+")


def tag_value(tags: str, prefix: str) -> str:
    """The humanized value of the first tag under ``prefix``.

    ``uworld::system::cardiovascular-system`` with the prefix
    ``uworld::system`` becomes ``Cardiovascular system``: the prefix is
    removed, hyphens and underscores become spaces, and the first letter is
    capitalized.
    """
    wanted = prefix.strip().strip(":")
    if not wanted:
        return ""
    for tag in tags.split():
        if tag.startswith(wanted + "::"):
            raw = tag[len(wanted) + 2 :]
        elif tag == wanted:
            raw = ""
        else:
            continue
        value = _TAG_SEPARATOR.sub(" ", raw).strip()
        if not value:
            return ""
        return value[:1].upper() + value[1:]
    return ""


def _filter_run(
    node: Filter,
    *,
    fields: Mapping[str, str],
    specials: Mapping[str, str] | None,
) -> RenderRun | None:
    if node.name == "tag":
        tags = (specials or {}).get("Tags", "")
        return RenderRun("text", _escaped(tag_value(tags, node.argument)))
    raw = _resolve_raw(node.argument, fields=fields, specials=specials)
    if raw is None:
        text = ""
    else:
        text = raw
    if node.name == "text":
        value = _escaped(html_to_text(text))
        note_kind = note_field_kind(node.argument)
        if note_kind is not None and value.strip():
            return RenderRun(note_kind, value)
        return RenderRun("text", value)
    if node.name == "hint":
        return RenderRun("hint", text) if text else None
    if node.name == "type":
        expected = html_to_text(text).strip()
        return RenderRun("type", expected, node.modifiers) if expected else None
    if node.name == "furigana":
        return RenderRun("text", _ruby_text(html_to_text(text)))
    if node.name == "kana":
        return RenderRun("text", _kana_text(html_to_text(text)))
    if node.name == "kanji":
        return RenderRun("text", _kanji_text(html_to_text(text)))
    return None


def render_template_runs(
    nodes: Sequence[Node],
    *,
    fields: Mapping[str, str],
    specials: Mapping[str, str] | None = None,
    virtual_tokens: Container[str] = frozenset(),
    virtual_text: Mapping[str, str] | None = None,
    front_side: Sequence[RenderRun] = (),
) -> tuple[RenderRun, ...]:
    """Evaluate an AST into text, marker, hint, and type runs."""
    runs: list[RenderRun] = []

    def append_text(value: str) -> None:
        if not value:
            return
        if runs and runs[-1].kind == "text":
            last = runs[-1]
            runs[-1] = RenderRun("text", last.text + value)
        else:
            runs.append(RenderRun("text", value))

    substitutions = virtual_text or {}
    for node in nodes:
        if isinstance(node, Text):
            append_text(node.text)
        elif isinstance(node, Name):
            name = node.name
            if name in substitutions:
                append_text(substitutions[name])
            elif name in virtual_tokens:
                runs.append(
                    RenderRun(
                        "correct_answers"
                        if name == "correct_answers"
                        else "choices"
                    )
                )
            elif name == "FrontSide":
                if front_side:
                    runs.extend(front_side)
            elif specials is not None and name in specials:
                append_text(_escaped(specials[name]))
            else:
                value = fields.get(name, "")
                note_kind = note_field_kind(name)
                if note_kind is not None and html_to_text(value).strip():
                    runs.append(RenderRun(note_kind, value))
                else:
                    append_text(value)
        elif isinstance(node, Filter):
            run = _filter_run(node, fields=fields, specials=specials)
            if run is not None:
                if run.kind == "text":
                    append_text(run.text)
                else:
                    runs.append(run)
        elif isinstance(node, Conditional):
            include = _truthy(
                node.name,
                fields=fields,
                specials=specials,
                front_side=front_side,
            )
            if include == node.positive:
                runs.extend(
                    render_template_runs(
                        node.children,
                        fields=fields,
                        specials=specials,
                        virtual_tokens=virtual_tokens,
                        virtual_text=virtual_text,
                        front_side=front_side,
                    )
                )
    return tuple(runs)


def runs_text(
    runs: Sequence[RenderRun], *, include_notes: bool = True
) -> str:
    """Join the textual runs; note runs are content unless explicitly excluded."""
    return "".join(
        run.text
        for run in runs
        if run.kind == "text"
        or (include_notes and run.kind in NOTE_FIELD_KINDS)
    )


def rewrite_template(
    source: str,
    *,
    rename: Mapping[str, str] | None = None,
    removed: Container[str] = frozenset(),
) -> str:
    """Rename or remove field references in a template without parsing strictly.

    Plain references and filter arguments are rewritten. A removed field's conditional
    markers are deleted while its content stays, so no nested text is lost.
    """
    mapping = rename or {}
    parts: list[str] = []
    position = 0
    for match in TOKEN_PATTERN.finditer(source):
        parts.append(source[position : match.start()])
        position = match.end()
        token = match.group(0)
        inner = match.group(1).strip()
        if not inner:
            parts.append(token)
            continue
        marker = inner[0]
        if marker in (POSITIVE, NEGATIVE, CLOSE):
            name = inner[1:].strip()
            if name in removed:
                continue
            parts.append(f"{{{{{marker}{mapping.get(name, name)}}}}}")
            continue
        if ":" in inner and inner.partition(":")[0].strip().casefold() == "tag":
            # Tag prefixes are not field names; leave the filter intact.
            parts.append(token)
            continue
        segments = [part.strip() for part in inner.split(":")]
        head = segments[0].casefold() if segments else ""
        if len(segments) >= 2 and (
            head in SUPPORTED_FILTERS or head in UNSUPPORTED_FILTERS
        ):
            argument = segments[-1]
            if argument in removed:
                continue
            segments[-1] = mapping.get(argument, argument)
            parts.append("{{" + ":".join(segments) + "}}")
            continue
        if inner in removed:
            continue
        parts.append(f"{{{{{mapping.get(inner, inner)}}}}}")
    parts.append(source[position:])
    return "".join(parts)
