"""Soft-deletion reasons and the recycle-bin batch identity.

Only ``USER`` rows are listed in the content Recycle Bin. The other reasons
record automatic or non-user deletions so a later restore never resurrects a
card type removal, a cloze/type conversion, or an assistant undo.
"""

from __future__ import annotations

from uuid import UUID, uuid4

USER = "user"
TEMPLATE = "template"
SYSTEM = "system"
UNDO = "undo"

REASONS = frozenset({USER, TEMPLATE, SYSTEM, UNDO})


def new_deletion_batch() -> UUID:
    """One identity shared by a note and every card deleted with it."""
    return uuid4()
