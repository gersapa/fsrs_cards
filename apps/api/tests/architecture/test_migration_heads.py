"""Enforce a single, linear Alembic migration chain and a known head.

Parallel workstreams are the reason this guard exists: the migration chain is a
serial ordering point. Two branches that both create the next revision produce
two heads, which breaks ``alembic upgrade head`` and the desktop fast path.
"""

from __future__ import annotations

import re
from pathlib import Path

from alembic.script import ScriptDirectory

from fsrs_cards_api.infrastructure.database.schema import EXPECTED_ALEMBIC_REVISION
from tests.support import API_ROOT, alembic_config, sqlite_url

ENV = API_ROOT / "migrations" / "env.py"
REVISION_RE = re.compile(r"^\d{4}_[a-z0-9_]+$")
WIDTH_RE = re.compile(r"^VERSION_NUM_LENGTH = (\d+)$", re.MULTILINE)


def script_directory() -> ScriptDirectory:
    # ScriptDirectory only reads the migration scripts; the URL is never connected.
    return ScriptDirectory.from_config(
        alembic_config(sqlite_url(API_ROOT / "data" / "unused.sqlite"))
    )


def test_has_exactly_one_base_and_one_head() -> None:
    script = script_directory()
    assert len(script.get_bases()) == 1, script.get_bases()
    assert len(script.get_heads()) == 1, script.get_heads()
    assert script.get_current_head() == EXPECTED_ALEMBIC_REVISION


def test_chain_is_linear() -> None:
    revisions = list(script_directory().walk_revisions())
    assert revisions, "the migration chain is empty"
    children: dict[str, list[str]] = {}
    revision_ids = {revision.revision for revision in revisions}
    for revision in revisions:
        assert REVISION_RE.fullmatch(revision.revision), revision.revision
        assert revision.down_revision is None or isinstance(
            revision.down_revision, str
        ), f"{revision.revision} has a branch-merge down_revision"
        if isinstance(revision.down_revision, str):
            assert revision.down_revision in revision_ids, (
                revision.revision,
                revision.down_revision,
            )
            children.setdefault(revision.down_revision, []).append(revision.revision)
    branched = {parent: kids for parent, kids in children.items() if len(kids) > 1}
    assert not branched, f"revisions with more than one child: {branched}"


def test_filenames_match_revision_ids() -> None:
    for revision in script_directory().walk_revisions():
        assert revision.path is not None, revision.revision
        assert Path(revision.path).stem == revision.revision, (
            Path(revision.path).name,
            revision.revision,
        )


def test_revision_ids_fit_the_version_table() -> None:
    """Long revision ids are safe only because ``env.py`` widens the table."""
    text = ENV.read_text(encoding="utf-8")
    match = WIDTH_RE.search(text)
    assert match, "migrations/env.py must declare VERSION_NUM_LENGTH"
    width = int(match.group(1))
    assert width >= 64, "the version table must fit the longest revision id"
    too_long = [
        (revision.revision, len(revision.revision))
        for revision in script_directory().walk_revisions()
        if len(revision.revision) > width
    ]
    assert not too_long, f"revision ids exceed VARCHAR({width}): {too_long}"
