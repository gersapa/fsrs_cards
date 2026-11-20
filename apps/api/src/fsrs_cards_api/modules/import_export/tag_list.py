"""Comma-separated tag lists with CSV-style quoting.

The tag-list cell uses a comma boundary and RFC-4180-style double quotes so a
tag may contain a comma or a quote. This module is the single grammar shared by
the delimited importer, the table exporters, and the frontend mirror in
``apps/workbench/src/tags/tagList.ts``.

Grammar:

- items are separated by commas; empty items are dropped;
- surrounding whitespace is ignored;
- an item may be quoted; ``""`` inside quotes is a literal quote;
- an unterminated quote takes the rest of the input (lenient for live input);
- nesting with ``::`` is literal and never interpreted here.

The codec does not lower-case, Unicode-normalize, or deduplicate; callers keep
their existing normalization.
"""

from __future__ import annotations

from collections.abc import Iterable

TAG_LIST_DELIMITER = ","
TAG_LIST_QUOTE = '"'


def parse_tag_list(text: str) -> tuple[str, ...]:
    """Split a tag-list cell into trimmed, non-empty tags."""
    items: list[str] = []
    buffer: list[str] = []
    in_quotes = False
    at_item_start = True
    index = 0
    length = len(text)
    while index < length:
        char = text[index]
        if in_quotes:
            if char == TAG_LIST_QUOTE:
                if index + 1 < length and text[index + 1] == TAG_LIST_QUOTE:
                    buffer.append(TAG_LIST_QUOTE)
                    index += 2
                    continue
                in_quotes = False
                index += 1
                continue
            buffer.append(char)
            index += 1
            continue
        if char == TAG_LIST_DELIMITER:
            _append_item(items, buffer)
            buffer = []
            at_item_start = True
            index += 1
            continue
        if at_item_start and char.isspace():
            index += 1
            continue
        if at_item_start and char == TAG_LIST_QUOTE:
            in_quotes = True
            at_item_start = False
            index += 1
            continue
        buffer.append(char)
        at_item_start = False
        index += 1
    _append_item(items, buffer)
    return tuple(items)


def format_tag_list(tags: Iterable[str]) -> str:
    """Join tags with ``", "``, quoting any tag that needs it."""
    parts: list[str] = []
    for raw in tags:
        tag = raw.strip()
        if not tag:
            continue
        if _needs_quotes(tag):
            escaped = tag.replace(TAG_LIST_QUOTE, TAG_LIST_QUOTE * 2)
            parts.append(f"{TAG_LIST_QUOTE}{escaped}{TAG_LIST_QUOTE}")
        else:
            parts.append(tag)
    return f"{TAG_LIST_DELIMITER} ".join(parts)


def _append_item(items: list[str], buffer: list[str]) -> None:
    tag = "".join(buffer).strip()
    if tag:
        items.append(tag)


def _needs_quotes(tag: str) -> bool:
    return any(
        char in tag
        for char in (TAG_LIST_DELIMITER, TAG_LIST_QUOTE, "\r", "\n")
    )
