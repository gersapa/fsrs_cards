"""Enforce documentation index coverage, link resolution, and the CLAUDE.md budget.

The documentation index (``docs/README.md``) and the ADR index
(``docs/decisions/README.md``) are the single navigation surface for the
repository. This module fails when a document is unindexed, a relative link
breaks, the help-topic union drifts from ``docs/help``, or ``CLAUDE.md`` grows
past its always-on budget.
"""

from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import unquote

REPO_ROOT = Path(__file__).resolve().parents[4]
DOCS = REPO_ROOT / "docs"
DOCS_INDEX = DOCS / "README.md"
DECISIONS = DOCS / "decisions"
DECISIONS_INDEX = DECISIONS / "README.md"
CLAUDE = REPO_ROOT / "CLAUDE.md"
ROOT_README = REPO_ROOT / "README.md"
HELP_TS = REPO_ROOT / "apps" / "workbench" / "src" / "shell" / "help.ts"

# CLAUDE.md is loaded into every session. Keep it a routing table, not a manual.
CLAUDE_MAX_LINES = 200

LINK_RE = re.compile(r"\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+[\"'][^\"']*[\"'])?\s*\)")
FENCE_RE = re.compile(r"^\s*(```|~~~)")
SCHEME_RE = re.compile(r"^(?:[A-Za-z][A-Za-z0-9+.-]*:|#)")
DRIVE_RE = re.compile(r"^[A-Za-z]:[\\/]")


def read(path: Path) -> str:
    """Read Markdown as text; five older ADRs contain cp1252 punctuation."""
    return path.read_text(encoding="utf-8", errors="replace")


def iter_relative_links(path: Path):
    """Yield ``(line_number, target)`` for non-fenced relative Markdown links."""
    in_fence = False
    for number, line in enumerate(read(path).splitlines(), start=1):
        if FENCE_RE.match(line):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        for raw in LINK_RE.findall(line):
            target = raw.strip()
            if target.startswith("<") and target.endswith(">"):
                target = target[1:-1].strip()
            if not target or SCHEME_RE.match(target) or DRIVE_RE.match(target):
                continue
            if target.startswith("/"):
                continue
            target = target.split("#", 1)[0].split("?", 1)[0]
            if target:
                yield number, unquote(target)


def resolved_links(path: Path) -> set[Path]:
    return {(path.parent / target).resolve() for _, target in iter_relative_links(path)}


def markdown_files(root: Path) -> set[Path]:
    return {path.resolve() for path in root.rglob("*.md")}


def _missing(names: set[Path], index: Path) -> str:
    return (
        "\n".join(f"  {path.relative_to(REPO_ROOT).as_posix()}" for path in sorted(names))
        + f"\nAdd an inline relative Markdown link to {index.relative_to(REPO_ROOT).as_posix()}."
    )


def test_claude_md_stays_within_line_budget() -> None:
    count = len(read(CLAUDE).splitlines())
    assert count <= CLAUDE_MAX_LINES, (
        f"CLAUDE.md is {count} lines (hard cap {CLAUDE_MAX_LINES}). Move task-specific "
        "detail into the owning docs/ document and add a routing-table row instead."
    )


def test_docs_index_lists_every_document() -> None:
    assert DOCS_INDEX.is_file(), "docs/README.md is the documentation index."
    assert DECISIONS_INDEX.is_file(), "docs/decisions/README.md is the ADR index."

    indexed = resolved_links(DOCS_INDEX)
    exemptions = {DOCS_INDEX.resolve(), DECISIONS_INDEX.resolve()}
    required = markdown_files(DOCS) - markdown_files(DECISIONS) - exemptions
    missing = required - indexed
    assert not missing, "Unindexed documents:\n" + _missing(missing, DOCS_INDEX)

    assert DECISIONS_INDEX.resolve() in indexed, (
        "docs/README.md must link the ADR index at docs/decisions/README.md."
    )
    assert DOCS_INDEX.resolve() in resolved_links(CLAUDE), "CLAUDE.md must link docs/README.md."
    assert DOCS_INDEX.resolve() in resolved_links(ROOT_README), (
        "README.md must link docs/README.md."
    )


def test_decisions_index_lists_every_adr() -> None:
    adrs = markdown_files(DECISIONS) - {DECISIONS_INDEX.resolve()}
    missing = adrs - resolved_links(DECISIONS_INDEX)
    assert not missing, "Unindexed ADRs:\n" + _missing(missing, DECISIONS_INDEX)


def test_relative_markdown_links_resolve() -> None:
    sources = [CLAUDE, ROOT_README, *sorted(markdown_files(DOCS))]
    broken: list[str] = []
    for source in sources:
        for number, target in iter_relative_links(source):
            if not (source.parent / target).resolve().exists():
                broken.append(f"  {source.relative_to(REPO_ROOT).as_posix()}:{number} -> {target}")
    assert not broken, "Broken relative Markdown links:\n" + "\n".join(broken)


def test_help_topics_match_help_files() -> None:
    source = read(HELP_TS)
    match = re.search(r"export type HelpTopic\s*=\s*(.*?);", source, re.S)
    assert match, (
        "Could not parse the HelpTopic union in apps/workbench/src/shell/help.ts. "
        "Update this parser or restore the union format."
    )
    declared = set(re.findall(r"[\"']([^\"']+)[\"']", match.group(1)))
    files = {path.stem for path in (DOCS / "help").glob("*.md")}
    assert declared == files, (
        "HelpTopic values and docs/help/*.md disagree.\n"
        f"  Declared but missing a file: {sorted(declared - files)}\n"
        f"  Files but not declared: {sorted(files - declared)}"
    )
