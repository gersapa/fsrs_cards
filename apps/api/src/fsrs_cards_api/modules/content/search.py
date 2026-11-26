"""Anki-style search for the card browser.

The browser supports the commonly used subset of Anki's search syntax. Terms are
combined with AND, ``or`` separates alternatives, parentheses group, and a
leading ``-`` negates a term. Quoted values keep their spaces.

Supported terms:

* bare words: substring match across the note's searchable fields
* ``deck:name``: the deck or any of its subdecks (``deck:Default`` also finds
  ``Default::Spanish``)
* ``deckexact:name``: exactly that deck path, without subdecks or substrings
* ``note:type`` / ``noteexact:type``: note type name or key; the exact form
  does not fall back to a substring match
* ``tag:name``: the tag or a child tag (``tag:geo`` finds ``geo::europe``)
* ``tagexact:name``: exactly that tag name, without child tags or substrings
* ``field:value``: one field, when ``field`` is a real field name
* ``is:new|learn|review|due|suspended|buried|flagged|marked|young|mature``
* ``flag:0``–``flag:7``
* ``added:N`` / ``edited:N`` / ``rated:N``: within the last N study days,
  counting today (``N=1`` is today, ``N=7`` is today plus the previous six)
* ``due:N``: due within N study days (0 means today)
* ``prop:reps>=2``, ``prop:lapses>3``, ``prop:difficulty<5``,
  ``prop:stability>=21``, ``prop:importance>=b``, ``prop:flag=1``,
  ``prop:due<=0``, ``prop:interval>=10``, ``prop:retention>=0.85``,
  ``prop:last_review<=30`` (days ago), ``prop:postpones>=1``
* ``prop:added_day>=2026-01-01``, ``prop:last_day>=2026-01-01``, and
  ``prop:due_day<=2026-06-30``: absolute study-day date ranges

``*`` matches any run of characters and ``_`` matches one character inside a
value. Bare terms and field values are case-insensitive.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Protocol, cast

from fsrs_core.kernel.enums import State

from .errors import InvalidSearch
from .importance import TIER_TO_INT, Tier
from .models import BrowserRow

_IDENTIFIER = re.compile(r"^(?P<key>[A-Za-z_][A-Za-z0-9_]*):(?P<value>.*)$", re.DOTALL)
_PROPERTY = re.compile(
    r"^(?P<name>[A-Za-z_]+)(?P<op>!=|>=|<=|=|<|>)(?P<value>.+)$"
)
_DAY_TERM = re.compile(r"^\d+$")
_TOKEN = re.compile(
    r"""\s*(\(|\)|(?:[^\s()"']|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|(?<=\w)'(?=\w))+)"""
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
    {
        "reps",
        "lapses",
        "difficulty",
        "stability",
        "importance",
        # One-release alias for saved searches written before the rename.
        "priority",
        "flag",
        "due",
        "retention",
        "interval",
        "last_review",
        "postpones",
        "last_day",
        "due_day",
        "added_day",
    }
)
DATE_PROPERTIES = frozenset({"last_day", "due_day", "added_day"})


class SearchNode(Protocol):
    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool: ...


@dataclass(frozen=True, slots=True)
class MatchAll:
    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        return True


@dataclass(frozen=True, slots=True)
class And:
    children: tuple[SearchNode, ...]

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        return all(
            child.matches(
                row, now=now, today=today, case_sensitive=case_sensitive
            )
            for child in self.children
        )


@dataclass(frozen=True, slots=True)
class Or:
    children: tuple[SearchNode, ...]

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        return any(
            child.matches(
                row, now=now, today=today, case_sensitive=case_sensitive
            )
            for child in self.children
        )


@dataclass(frozen=True, slots=True)
class Not:
    child: SearchNode

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        return not self.child.matches(
            row, now=now, today=today, case_sensitive=case_sensitive
        )


def _text_match(
    value: str,
    needle: str,
    *,
    case_sensitive: bool = False,
) -> bool:
    """Match on casefolded text by default, or exactly when Match case is on.

    Wildcards use the same folding contract as bare terms. This keeps the
    Python evaluator identical to the SQL read model, including the rare
    Unicode full-fold cases where ``re.IGNORECASE`` used to differ.
    """
    if case_sensitive:
        folded_value, folded_needle = value, needle
    else:
        folded_value = value.casefold()
        folded_needle = needle.casefold()
    if "*" in folded_needle or "_" in folded_needle:
        pattern = "".join(
            ".*" if char == "*" else "." if char == "_" else re.escape(char)
            for char in folded_needle
        )
        return re.fullmatch(pattern, folded_value, re.DOTALL) is not None
    return folded_needle in folded_value


def deck_path_matches(
    path: str,
    name: str,
    *,
    case_sensitive: bool = False,
) -> bool:
    wanted = name if case_sensitive else name.casefold()
    folded_path = path if case_sensitive else path.casefold()
    return (
        folded_path == wanted
        or folded_path.startswith(f"{wanted}::")
        or _text_match(path, name, case_sensitive=case_sensitive)
    )


def note_type_matches(
    key: str,
    name: str,
    wanted: str,
    *,
    case_sensitive: bool = False,
) -> bool:
    folded = wanted if case_sensitive else wanted.casefold()
    key_value = key if case_sensitive else key.casefold()
    name_value = name if case_sensitive else name.casefold()
    return (
        folded in (key_value, name_value)
        or _text_match(name, wanted, case_sensitive=case_sensitive)
        or _text_match(key, wanted, case_sensitive=case_sensitive)
    )


@dataclass(frozen=True, slots=True)
class TextCondition:
    text: str

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        return any(
            _text_match(
                row.fields.get(name, ""),
                self.text,
                case_sensitive=case_sensitive,
            )
            for name in row.searchable_field_names
        )


@dataclass(frozen=True, slots=True)
class FieldCondition:
    field: str
    text: str

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        wanted = self.field if case_sensitive else self.field.casefold()
        name = next(
            (
                candidate
                for candidate in row.field_names
                if (
                    candidate if case_sensitive else candidate.casefold()
                )
                == wanted
            ),
            None,
        )
        if name is None:
            return False
        return _text_match(
            row.fields.get(name, ""),
            self.text,
            case_sensitive=case_sensitive,
        )


@dataclass(frozen=True, slots=True)
class DeckCondition:
    name: str
    exact: bool = False

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        if self.exact:
            path = row.deck_path if case_sensitive else row.deck_path.casefold()
            wanted = self.name if case_sensitive else self.name.casefold()
            return path == wanted
        return deck_path_matches(
            row.deck_path,
            self.name,
            case_sensitive=case_sensitive,
        )


@dataclass(frozen=True, slots=True)
class NoteTypeCondition:
    name: str
    exact: bool = False

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        if self.exact:
            wanted = self.name if case_sensitive else self.name.casefold()
            key = row.note_type if case_sensitive else row.note_type.casefold()
            name = (
                row.note_type_name
                if case_sensitive
                else row.note_type_name.casefold()
            )
            return wanted in (key, name)
        return note_type_matches(
            row.note_type,
            row.note_type_name,
            self.name,
            case_sensitive=case_sensitive,
        )


@dataclass(frozen=True, slots=True)
class TagCondition:
    tag: str
    exact: bool = False

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        wanted = self.tag if case_sensitive else self.tag.casefold()
        for tag in row.tags:
            folded = tag if case_sensitive else tag.casefold()
            if folded == wanted:
                return True
            if self.exact:
                continue
            if folded.startswith(f"{wanted}::"):
                return True
            if "*" in self.tag or "_" in self.tag:
                if _text_match(tag, self.tag, case_sensitive=case_sensitive):
                    return True
        return False


@dataclass(frozen=True, slots=True)
class IsCondition:
    value: str

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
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

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        return row.flag == self.flag


@dataclass(frozen=True, slots=True)
class DaysCondition:
    field: str
    days: int

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        earliest = today - timedelta(days=self.days - 1)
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


def _property_value(
    row: BrowserRow, name: str, today: date
) -> float | date | None:
    match name:
        case "reps":
            return float(row.reps)
        case "lapses":
            return float(row.lapses)
        case "difficulty":
            return row.difficulty
        case "stability":
            return row.stability
        case "importance":
            return row.importance_value_tenths / 10.0
        case "flag":
            return float(row.flag)
        case "due":
            return float((row.due_day - today).days)
        case "retention":
            return row.retention
        case "interval":
            return row.interval_days
        case "last_review":
            if row.last_review_day is None:
                return None
            return float((today - row.last_review_day).days)
        case "postpones":
            return float(row.postponed_count)
        case "last_day":
            return row.last_review_day
        case "due_day":
            return row.due_day
        case "added_day":
            return row.created_day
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

# Higher importance value means a lower (better) tier number, so a value
# comparison against a tier letter inverts.
_TIER_OPS = {
    "=": "=",
    "!=": "!=",
    "<": ">",
    "<=": ">=",
    ">": "<",
    ">=": "<=",
}


@dataclass(frozen=True, slots=True)
class ImportanceCondition:
    """``prop:importance``: compare a tier letter or the global label value.

    A letter such as ``>=b`` compares tiers (value order inverted, because tier
    numbers run a=1 > b=2 > c=3). A number compares the card's resolved value
    in decimal units (the same values the labels expose).
    """

    op: str
    tier: int | None = None
    value: float | None = None

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        if self.tier is not None:
            actual: float = float(row.importance)
            expected = float(self.tier)
            return bool(_OPS[_TIER_OPS[self.op]](actual, expected))
        assert self.value is not None
        return bool(_OPS[self.op](row.importance_value_tenths / 10.0, self.value))


@dataclass(frozen=True, slots=True)
class PropertyCondition:
    prop: str
    op: str
    value: float | date

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        actual = _property_value(row, self.prop, today)
        if actual is None:
            return False
        return bool(_OPS[self.op](actual, self.value))


@dataclass(frozen=True, slots=True)
class SearchExpression:
    root: SearchNode

    def matches(
        self,
        row: BrowserRow,
        *,
        now: datetime,
        today: date,
        case_sensitive: bool = False,
    ) -> bool:
        return self.root.matches(
            row, now=now, today=today, case_sensitive=case_sensitive
        )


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
    if key == "deckexact":
        return DeckCondition(value, exact=True)
    if key in {"note", "notetype"}:
        return NoteTypeCondition(value)
    if key in {"noteexact", "notetypeexact"}:
        return NoteTypeCondition(value, exact=True)
    if key == "tag":
        return TagCondition(value)
    if key == "tagexact":
        return TagCondition(value, exact=True)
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
        name = parsed.group("name").casefold() if parsed else ""
        if parsed is None or name not in PROPERTY_NAMES:
            raise InvalidSearch(
                "prop: takes a property comparison such as prop:lapses>=2. "
                "Available properties: due, flag, reps, lapses, difficulty, "
                "stability, importance, retention, interval, last_review, "
                "postpones, last_day, due_day, added_day."
            )
        op = parsed.group("op")
        raw = _unquote(parsed.group("value").strip())
        if name in ("importance", "priority"):
            tier = TIER_TO_INT.get(cast(Tier, raw.strip().casefold()))
            if tier is not None:
                return ImportanceCondition(op, tier=tier)
            try:
                number = float(raw)
            except ValueError as error:
                raise InvalidSearch(
                    f"{name} takes a tier letter (a, b, c) or a number, as in "
                    f"prop:{name}>=b."
                ) from error
            return ImportanceCondition(op, value=number)
        if name in DATE_PROPERTIES:
            try:
                parsed_date = date.fromisoformat(raw)
            except ValueError as error:
                raise InvalidSearch(
                    f"{name} takes a date such as 2026-01-31."
                ) from error
            return PropertyCondition(name, op, parsed_date)
        try:
            number = float(raw)
        except ValueError as error:
            raise InvalidSearch(
                f"{name} takes a number, as in prop:{name}{op}2."
            ) from error
        return PropertyCondition(name, op, number)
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
