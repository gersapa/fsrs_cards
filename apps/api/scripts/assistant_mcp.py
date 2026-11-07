"""Stdio MCP bridge for a scoped external assistant.

Environment:
    FSRS_CARDS_API_URL              default http://127.0.0.1:8000
    FSRS_CARDS_AUTOMATION_TOKEN     required, created in Settings -> External assistant

The bridge exposes read and propose tools only. It has no approve, reject, undo,
delete, settings, scheduling, database, or filesystem tool. The app remains the
only approval surface. The token is never printed or logged.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any
from uuid import uuid4

from mcp.server.mcpserver import MCPServer

API_URL = os.environ.get("FSRS_CARDS_API_URL", "http://127.0.0.1:8000").rstrip("/")
TOKEN = os.environ.get("FSRS_CARDS_AUTOMATION_TOKEN", "").strip()

server = MCPServer(
    name="fsrs-cards",
    instructions=(
        "Read and propose from the learner's FSRS Cards library. Nothing is "
        "written until the learner approves a draft in the app's AI Inbox. "
        "Use get_note_type before proposing notes; never guess field names. "
        "You cannot approve, reject, undo, delete, schedule, or change settings."
    ),
)


def _call(
    method: str,
    path: str,
    payload: dict[str, Any] | None = None,
) -> str:
    if TOKEN == "":
        return json.dumps(
            {"error": "missing_token", "message": "FSRS_CARDS_AUTOMATION_TOKEN is not set."}
        )
    body = (
        json.dumps(payload).encode("utf-8")
        if payload is not None
        else None
    )
    request = urllib.request.Request(
        f"{API_URL}{path}",
        data=body,
        method=method,
        headers={
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Authorization": f"Bearer {TOKEN}",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.read().decode("utf-8")
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace")
        return json.dumps(
            {
                "error": f"http_{error.code}",
                "message": detail[:2_000],
            }
        )
    except urllib.error.URLError as error:
        return json.dumps(
            {
                "error": "app_unreachable",
                "message": (
                    "The FSRS Cards app is not running or its API is not "
                    f"reachable: {error.reason}"
                ),
            }
        )


@server.tool(description="List the learner's decks.")
def list_decks() -> str:
    return _call("GET", "/v1/bridge/decks")


@server.tool(description="List the learner's tags with usage counts.")
def list_tags() -> str:
    return _call("GET", "/v1/bridge/tags")


@server.tool(
    description=(
        "List note types and their field names. Use get_note_type before "
        "proposing a note."
    )
)
def list_note_types() -> str:
    return _call("GET", "/v1/bridge/note-types")


@server.tool(
    description=(
        "Read one note type's real field keys, required flags, and template "
        "roles. Never guess field names."
    )
)
def get_note_type(note_type: str) -> str:
    return _call(
        "POST",
        "/v1/bridge/note-type",
        {"note_type": note_type},
    )


@server.tool(
    description=(
        "Search the learner's cards with Anki-style syntax. Returns content "
        "and identity only; no scheduling state."
    )
)
def search_cards(query: str, limit: int = 20) -> str:
    return _call(
        "POST",
        "/v1/bridge/search-cards",
        {"query": query, "limit": max(1, min(limit, 50))},
    )


@server.tool(description="Read one note by id.")
def get_note(note_id: str) -> str:
    return _call("POST", "/v1/bridge/get-note", {"note_id": note_id})


@server.tool(
    description=(
        "Find notes semantically related to a query or a source note. Provide "
        "exactly one of query or note_id. Requires the local retrieval index."
    )
)
def find_related(
    query: str | None = None,
    note_id: str | None = None,
    filter: str = "",
    limit: int = 10,
) -> str:
    return _call(
        "POST",
        "/v1/bridge/find-related",
        {
            "query": query,
            "note_id": note_id,
            "filter": filter,
            "limit": max(1, min(limit, 30)),
        },
    )


@server.tool(
    description=(
        "Draft notes in the learner's AI Inbox. Nothing is written until the "
        "learner approves in the app. Provide explicit deck_id and note_type, "
        "and use get_note_type for the field keys. Returns the pending batch."
    )
)
def propose_notes(
    title: str,
    items: list[dict[str, Any]],
) -> str:
    if not 1 <= len(items) <= 20:
        return json.dumps(
            {"error": "invalid_batch", "message": "propose_notes needs 1 to 20 items."}
        )
    return _call(
        "POST",
        "/v1/bridge/proposals",
        {
            "client_request_id": str(uuid4()),
            "kind": "create_notes",
            "title": title,
            "source_provider": "mcp",
            "source_model": None,
            "provenance_tag": True,
            "items": items,
        },
    )


@server.tool(
    description="List the learner's scheduling presets. A new deck needs one."
)
def list_presets() -> str:
    return _call("GET", "/v1/bridge/presets")


@server.tool(
    description=(
        "Page through notes matching an Anki-style query or an explicit note "
        "id list. Returns previews and ids, never full note bodies."
    )
)
def get_selection(
    query: str = "",
    note_ids: list[str] | None = None,
    offset: int = 0,
    limit: int = 20,
) -> str:
    return _call(
        "POST",
        "/v1/bridge/selection",
        {
            "scope": {"note_ids": note_ids or [], "query": query},
            "offset": max(0, offset),
            "limit": max(1, min(limit, 50)),
        },
    )


@server.tool(
    description=(
        "Draft a uniform add, remove, or replace tag change for a selection or "
        "query. Nothing is written until the learner approves. The marked tag "
        "is preserved."
    )
)
def propose_tags(
    mode: str,
    tags: list[str],
    note_ids: list[str] | None = None,
    query: str = "",
    title: str = "",
) -> str:
    if mode not in ("add", "remove", "replace"):
        return json.dumps(
            {
                "error": "invalid_mode",
                "message": "mode must be add, remove, or replace.",
            }
        )
    return _call(
        "POST",
        "/v1/bridge/tag-proposals",
        {
            "client_request_id": str(uuid4()),
            "title": title or None,
            "mode": mode,
            "tags": tags,
            "note_ids": note_ids or None,
            "query": query or None,
        },
    )


@server.tool(
    description=(
        "Draft rewrites of existing notes' fields. Nothing is written until "
        "the learner approves; scheduling never changes. Pass only the fields "
        "that change, keyed by the note type's real field names."
    )
)
def propose_updates(
    items: list[dict[str, Any]],
    title: str = "",
) -> str:
    if not 1 <= len(items) <= 20:
        return json.dumps(
            {
                "error": "invalid_batch",
                "message": "propose_updates needs 1 to 20 items.",
            }
        )
    return _call(
        "POST",
        "/v1/bridge/update-proposals",
        {
            "client_request_id": str(uuid4()),
            "title": title or None,
            "items": items,
        },
    )


@server.tool(
    description=(
        "Draft a new deck tree. Nothing is created until the learner approves. "
        "Call list_presets first; a root deck needs preset_id. Use parent_key "
        "to nest under another deck in this proposal."
    )
)
def propose_decks(
    decks: list[dict[str, Any]],
    title: str = "",
) -> str:
    if not 1 <= len(decks) <= 20:
        return json.dumps(
            {
                "error": "invalid_batch",
                "message": "propose_decks needs 1 to 20 decks.",
            }
        )
    return _call(
        "POST",
        "/v1/bridge/deck-proposals",
        {
            "client_request_id": str(uuid4()),
            "title": title or None,
            "decks": decks,
        },
    )


@server.tool(
    description=(
        "Draft moving notes to an existing deck. Nothing moves until the "
        "learner approves. The destination deck's preset applies to the moved "
        "cards."
    )
)
def propose_moves(
    deck_id: str,
    note_ids: list[str] | None = None,
    query: str = "",
    title: str = "",
) -> str:
    return _call(
        "POST",
        "/v1/bridge/move-proposals",
        {
            "client_request_id": str(uuid4()),
            "title": title or None,
            "deck_id": deck_id,
            "note_ids": note_ids or None,
            "query": query or None,
        },
    )


@server.tool(
    description=(
        "Count pending AI Inbox drafts by target deck. Read-only."
    )
)
def get_inbox_summary() -> str:
    return _call("GET", "/v1/bridge/inbox-summary")


def main() -> int:
    if TOKEN == "":
        print(
            "FSRS_CARDS_AUTOMATION_TOKEN is required. Create a token in "
            "Settings -> External assistant.",
            file=sys.stderr,
        )
        return 2
    server.run("stdio")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
