"""Anki-style search for the card browser.

The browser supports the commonly used subset of Anki's search syntax. Terms are
combined with AND, ``or`` separates alternatives, parentheses group, and a
leading ``-`` negates a term. Quoted values keep their spaces.

Supported terms:

* bare words: substring match across the note's searchable fields
* ``deck:name``: the deck or any of its subdecks (``deck:Default`` also finds
  ``Default::Spanish``)
* ``note:type``: note type name or key
* ``tag:name``: the tag or a child tag (``tag:geo`` finds ``geo::europe``)
* ``field:value``: one field, when ``field`` is a real field name
* ``is:new|learn|review|due|suspended|buried|flagged|marked|young|mature``
* ``flag:0``–``flag:7``
* ``added:N`` / ``edited:N`` / ``rated:N``: within the last N study days
* ``due:N``: due within N study days (0 means today)
* ``prop:reps>=2``, ``prop:lapses>3``, ``prop:difficulty<5``,
  ``prop:stability>=21``, ``prop:priority>=4``, ``prop:flag=1``,
  ``prop:due<=0``

``*`` matches any run of characters and ``_`` matches one character inside a
value. Bare terms and field values are case-insensitive.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Protocol

from fsrs_core.kernel.enums import State

from .errors import InvalidSearch
from .models import BrowserRow

_IDENTIFIER = re.compile(r"^(?P<key>[A-Za-z_][A-Za-z0-9_]*):(?P<value>.*)$", re.DOTALL)
_PROPERTY = re.compile(
    r"^(?P<name>[A-Za-z_]+)(?P<op>!=|>=|<=|=|<|>)(?P<value>-?\d+(?:\.\d+)?)$"
)
_DAY_TERM = re.compile(r"^\d+$")
_TOKEN = re.compile(
    r"""\s*(\(|\)|(?:[^\s()"']|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')+)"""
)

IS_VALUES = frozenset(
    {
        "new",
        "learn",
        "learning",
        "review",
        "due",
        "suspended",
        "buried",
        "flagged",
        "marked",
        "young",
        "mature",
    }
)

PROPERTY_NAMES = frozenset(
    {"reps", "lapses", "difficulty", "stability", "priority", "flag", "due"}
)


class SearchNode(Protocol):
    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool: ...


@dataclass(frozen=True, slots=True)
class MatchAll:
    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        return True


@dataclass(frozen=True, slots=True)
class And:
    children: tuple[SearchNode, ...]

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        return all(child.matches(row, now=now, today=today) for child in self.children)


@dataclass(frozen=True, slots=True)
class Or:
    children: tuple[SearchNode, ...]

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        return any(child.matches(row, now=now, today=today) for child in self.children)


@dataclass(frozen=True, slots=True)
class Not:
    child: SearchNode

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        return not self.child.matches(row, now=now, today=today)


def _text_match(value: str, needle: str) -> bool:
    if "*" in needle or "_" in needle:
        pattern = "".join(
            ".*" if char == "*" else "." if char == "_" else re.escape(char)
            for char in needle
        )
        return re.fullmatch(pattern, value, re.IGNORECASE | re.DOTALL) is not None
    return needle.casefold() in value.casefold()


@dataclass(frozen=True, slots=True)
class TextCondition:
    text: str

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        return any(
            _text_match(row.fields.get(name, ""), self.text)
            for name in row.searchable_field_names
        )


@dataclass(frozen=True, slots=True)
class FieldCondition:
    field: str
    text: str

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        name = next(
            (
                candidate
                for candidate in row.field_names
                if candidate.casefold() == self.field.casefold()
            ),
            None,
        )
        if name is None:
            return False
        return _text_match(row.fields.get(name, ""), self.text)


@dataclass(frozen=True, slots=True)
class DeckCondition:
    name: str

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        wanted = self.name.casefold()
        path = row.deck_path.casefold()
        return (
            path == wanted
            or path.startswith(f"{wanted}::")
            or _text_match(row.deck_path, self.name)
        )


@dataclass(frozen=True, slots=True)
class NoteTypeCondition:
    name: str

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        wanted = self.name.casefold()
        return (
            wanted in (row.note_type.casefold(), row.note_type_name.casefold())
            or _text_match(row.note_type_name, self.name)
            or _text_match(row.note_type, self.name)
        )


@dataclass(frozen=True, slots=True)
class TagCondition:
    tag: str

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        wanted = self.tag.casefold()
        for tag in row.tags:
            folded = tag.casefold()
            if folded == wanted or folded.startswith(f"{wanted}::"):
                return True
            if _text_match(tag, self.tag):
                return True
        return False


@dataclass(frozen=True, slots=True)
class IsCondition:
    value: str

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        match self.value:
            case "new":
                return row.state == State.NEW.value
            case "learn" | "learning":
                return row.state in (State.LEARNING.value, State.RELEARNING.value)
            case "review":
                return row.state == State.REVIEW.value
            case "due":
                return (
                    row.state != State.NEW.value
                    and row.due <= now
                    and not row.suspended
                    and not row.buried
                )
            case "suspended":
                return row.suspended
            case "buried":
                return row.buried
            case "flagged":
                return row.flag > 0
            case "marked":
                return row.marked
            case "young":
                return row.stability is not None and row.stability < 21
            case "mature":
                return row.stability is not None and row.stability >= 21
            case _:  # pragma: no cover - validated while parsing
                return False


@dataclass(frozen=True, slots=True)
class FlagCondition:
    flag: int

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        return row.flag == self.flag


@dataclass(frozen=True, slots=True)
class DaysCondition:
    field: str
    days: int

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        earliest = today - timedelta(days=self.days)
        match self.field:
            case "added":
                return row.created_day >= earliest
            case "edited":
                return row.updated_day >= earliest
            case "rated":
                return (
                    row.last_review_day is not None
                    and row.last_review_day >= earliest
                )
            case "due":
                return row.due_day <= today + timedelta(days=self.days)
            case _:  # pragma: no cover - validated while parsing
                return False


def _property_value(row: BrowserRow, name: str, today: date) -> float | None:
    match name:
        case "reps":
            return float(row.reps)
        case "lapses":
            return float(row.lapses)
        case "difficulty":
            return row.difficulty
        case "stability":
            return row.stability
        case "priority":
            return float(row.priority)
        case "flag":
            return float(row.flag)
        case "due":
            return float((row.due_day - today).days)
        case _:  # pragma: no cover - validated while parsing
            return None


_OPS = {
    "=": lambda left, right: left == right,
    "!=": lambda left, right: left != right,
    "<": lambda left, right: left < right,
    "<=": lambda left, right: left <= right,
    ">": lambda left, right: left > right,
    ">=": lambda left, right: left >= right,
}


@dataclass(frozen=True, slots=True)
class PropertyCondition:
    prop: str
    op: str
    value: float

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        actual = _property_value(row, self.prop, today)
        if actual is None:
            return False
        return bool(_OPS[self.op](actual, self.value))


@dataclass(frozen=True, slots=True)
class SearchExpression:
    root: SearchNode

    def matches(self, row: BrowserRow, *, now: datetime, today: date) -> bool:
        return self.root.matches(row, now=now, today=today)


EMPTY_SEARCH = SearchExpression(MatchAll())


def _unquote(token: str) -> str:
    if len(token) >= 2 and token[0] == token[-1] and token[0] in {'"', "'"}:
        return re.sub(r"\\(.)", r"\1", token[1:-1])
    return token


def _tokenize(text: str) -> list[str]:
    tokens: list[str] = []
    position = 0
    while position < len(text):
        match = _TOKEN.match(text, position)
        if match is None:
            break
        tokens.append(match.group(1))
        position = match.end()
    if text[position:].strip():
        raise InvalidSearch("Search contains an unbalanced quote.")
    return tokens


def _parse_atom(token: str) -> SearchNode:
    match = _IDENTIFIER.match(token)
    if match is None:
        return TextCondition(_unquote(token))
    key = match.group("key").casefold()
    value = _unquote(match.group("value").strip())
    if value == "":
        raise InvalidSearch(f"Search term {token!r} is missing a value.")
    if key == "deck":
        return DeckCondition(value)
    if key in {"note", "notetype"}:
        return NoteTypeCondition(value)
    if key == "tag":
        return TagCondition(value)
    if key == "is":
        folded = value.casefold()
        if folded not in IS_VALUES:
            raise InvalidSearch(
                f"Unknown is: filter {value!r}. Try is:new, is:due, is:suspended, "
                "is:buried, is:flagged, is:marked, is:young, or is:mature."
            )
        return IsCondition(folded)
    if key == "flag":
        if not _DAY_TERM.match(value) or not 0 <= int(value) <= 7:
            raise InvalidSearch("flag: takes a number from 0 to 7.")
        return FlagCondition(int(value))
    if key in {"added", "edited", "rated", "due"}:
        if not _DAY_TERM.match(value):
            raise InvalidSearch(f"{key}: takes a whole number of days.")
        return DaysCondition(key, int(value))
    if key == "prop":
        parsed = _PROPERTY.match(value)
        if parsed is None or parsed.group("name").casefold() not in PROPERTY_NAMES:
            raise InvalidSearch(
                "prop: takes a property comparison such as prop:lapses>=2. "
                "Available properties: due, flag, reps, lapses, difficulty, "
                "stability, priority."
            )
        return PropertyCondition(
            parsed.group("name").casefold(),
            parsed.group("op"),
            float(parsed.group("value")),
        )
    return FieldCondition(match.group("key"), value)


class _Parser:
    def __init__(self, tokens: Sequence[str]) -> None:
        self._tokens = tokens
        self._index = 0

    def parse(self) -> SearchNode:
        node = self._parse_expression()
        if self._peek() is not None:
            raise InvalidSearch(f"Unexpected {self._peek()!r} in search.")
        return node

    def _peek(self) -> str | None:
        if self._index >= len(self._tokens):
            return None
        return self._tokens[self._index]

    def _next(self) -> str:
        token = self._tokens[self._index]
        self._index += 1
        return token

    def _parse_expression(self) -> SearchNode:
        alternatives: list[SearchNode] = [self._parse_conjunction()]
        while True:
            token = self._peek()
            if token is None or token.casefold() != "or":
                break
            self._next()
            following = self._peek()
            if following is None or following == ")":
                raise InvalidSearch("Missing a search term after 'or'.")
            alternatives.append(self._parse_conjunction())
        if len(alternatives) == 1:
            return alternatives[0]
        return Or(tuple(alternatives))

    def _parse_conjunction(self) -> SearchNode:
        children: list[SearchNode] = []
        while True:
            token = self._peek()
            if token is None or token == ")" or token.casefold() == "or":
                break
            children.append(self._parse_unary())
        if not children:
            return MatchAll()
        if len(children) == 1:
            return children[0]
        return And(tuple(children))

    def _parse_unary(self) -> SearchNode:
        token = self._next()
        if token == "(":
            node = self._parse_expression()
            if self._peek() != ")":
                raise InvalidSearch("Missing closing parenthesis in search.")
            self._next()
            return node
        if token == ")":
            raise InvalidSearch("Unexpected closing parenthesis in search.")
        if token == "-":
            if self._peek() is None:
                raise InvalidSearch("A search negation is missing its term.")
            return Not(self._parse_unary())
        if token.startswith("-") and len(token) > 1:
            return Not(_parse_atom(token[1:]))
        return _parse_atom(token)


def parse_search(text: str) -> SearchExpression:
    stripped = text.strip()
    if stripped == "":
        return EMPTY_SEARCH
    tokens = _tokenize(stripped)
    if not tokens:
        return EMPTY_SEARCH
    return SearchExpression(_Parser(tokens).parse())
