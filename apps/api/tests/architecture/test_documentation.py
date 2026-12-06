"""Enforce documentation index coverage, link resolution, and document size budgets.

The documentation index (``docs/README.md``), the ADR index
(``docs/decisions/README.md``), and the archive index (``docs/archive/README.md``)
are the navigation surfaces for the repository. This module fails when a document is
unindexed, a relative link breaks, a living document exceeds its budget, the help-topic
union drifts from ``docs/help``, or ``CLAUDE.md`` grows past its always-on budget.
"""

from __future__ import annotations

import importlib.util
import json
import re
import sys
from pathlib import Path
from types import ModuleType
from urllib.parse import unquote

REPO_ROOT = Path(__file__).resolve().parents[4]
DOCS = REPO_ROOT / "docs"
DOCS_INDEX = DOCS / "README.md"
DECISIONS = DOCS / "decisions"
DECISIONS_INDEX = DECISIONS / "README.md"
ARCHIVE = DOCS / "archive"
ARCHIVE_INDEX = ARCHIVE / "README.md"
CLAUDE = REPO_ROOT / "CLAUDE.md"
ROOT_README = REPO_ROOT / "README.md"
HELP_TS = REPO_ROOT / "apps" / "workbench" / "src" / "shell" / "help.ts"

# CLAUDE.md is loaded into every session. Keep it a routing table, not a manual.
CLAUDE_MAX_LINES = 200

FRONT_MATTER_KEYS = ("title", "summary", "status", "date")
FRONT_MATTER_LINE_RE = re.compile(r"^([a-z_]+):\s*(.+)$")
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
SUMMARY_MAX = 200

LINK_RE = re.compile(r"\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+[\"'][^\"']*[\"'])?\s*\)")
FENCE_RE = re.compile(r"^\s*(```|~~~)")
SCHEME_RE = re.compile(r"^(?:[A-Za-z][A-Za-z0-9+.-]*:|#)")
DRIVE_RE = re.compile(r"^[A-Za-z]:[\\/]")


def read(path: Path) -> str:
    """Read Markdown as text; five older ADRs contain cp1252 punctuation."""
    return path.read_text(encoding="utf-8", errors="replace")


def split_front_matter(text: str) -> tuple[list[str], str] | None:
    """Return ``(front_matter_lines, body)`` when the document starts with YAML."""
    if not text.startswith("---\n"):
        return None
    end = text.find("\n---\n", 4)
    if end < 0:
        return None
    return text[4:end].splitlines(), text[end + 5 :]


def front_matter_values(path: Path) -> dict[str, str] | None:
    """Parse the restricted flat-YAML front matter used by docs/."""
    split = split_front_matter(read(path))
    if split is None:
        return None
    lines, _ = split
    values: dict[str, str] = {}
    for line in lines:
        match = FRONT_MATTER_LINE_RE.match(line)
        assert match, f"{path.relative_to(REPO_ROOT).as_posix()}: invalid front matter line {line!r}"
        key, raw = match.groups()
        try:
            value = json.loads(raw)
        except json.JSONDecodeError as error:
            raise AssertionError(
                f"{path.relative_to(REPO_ROOT).as_posix()}: invalid {key} value {raw!r}"
            ) from error
        assert isinstance(value, str), (
            f"{path.relative_to(REPO_ROOT).as_posix()}: {key} must be a string"
        )
        values[key] = value
    return values


def iter_relative_links(path: Path):
    """Yield ``(line_number, target)`` for non-fenced relative Markdown links."""
    text = read(path)
    split = split_front_matter(text)
    body = split[1] if split else text
    in_fence = False
    for number, line in enumerate(body.splitlines(), start=1):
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


def test_living_documents_stay_within_line_budget() -> None:
    generator = load_docs_generator()
    cap = generator.LIVING_DOC_MAX_LINES
    over: list[str] = []
    for path in generator.living_document_paths():
        count = len(read(path).splitlines())
        if count > cap:
            over.append(
                f"  {path.relative_to(REPO_ROOT).as_posix()}: {count} lines (cap {cap})"
            )
    assert not over, (
        "Living documents exceed the size budget. Split the document or move history "
        "into an ADR.\n" + "\n".join(over)
    )


def test_docs_index_lists_every_document() -> None:
    assert DOCS_INDEX.is_file(), "docs/README.md is the documentation index."
    assert DECISIONS_INDEX.is_file(), "docs/decisions/README.md is the ADR index."

    indexed = resolved_links(DOCS_INDEX)
    exemptions = {DOCS_INDEX.resolve(), DECISIONS_INDEX.resolve()}
    required = (
        markdown_files(DOCS)
        - markdown_files(DECISIONS)
        - markdown_files(ARCHIVE)
        - exemptions
    )
    missing = required - indexed
    assert not missing, "Unindexed documents:\n" + _missing(missing, DOCS_INDEX)

    assert DECISIONS_INDEX.resolve() in indexed, (
        "docs/README.md must link the ADR index at docs/decisions/README.md."
    )
    assert ARCHIVE_INDEX.resolve() in indexed, (
        "docs/README.md must link the archive index at docs/archive/README.md."
    )
    assert DOCS_INDEX.resolve() in resolved_links(CLAUDE), "CLAUDE.md must link docs/README.md."
    assert DOCS_INDEX.resolve() in resolved_links(ROOT_README), (
        "README.md must link docs/README.md."
    )


def test_decisions_index_lists_every_adr() -> None:
    adrs = markdown_files(DECISIONS) - {DECISIONS_INDEX.resolve()}
    missing = adrs - resolved_links(DECISIONS_INDEX)
    assert not missing, "Unindexed ADRs:\n" + _missing(missing, DECISIONS_INDEX)


def test_archive_index_lists_every_archived_document() -> None:
    archived = markdown_files(ARCHIVE) - {ARCHIVE_INDEX.resolve()}
    missing = archived - resolved_links(ARCHIVE_INDEX)
    assert not missing, "Unindexed archived documents:\n" + _missing(
        missing, ARCHIVE_INDEX
    )


def test_relative_markdown_links_resolve() -> None:
    sources = [CLAUDE, ROOT_README, *sorted(markdown_files(DOCS))]
    broken: list[str] = []
    for source in sources:
        for number, target in iter_relative_links(source):
            if not (source.parent / target).resolve().exists():
                broken.append(f"  {source.relative_to(REPO_ROOT).as_posix()}:{number} -> {target}")
    assert not broken, "Broken relative Markdown links:\n" + "\n".join(broken)


def test_documents_have_front_matter() -> None:
    problems: list[str] = []
    for path in sorted(markdown_files(DOCS)):
        relative = path.relative_to(REPO_ROOT).as_posix()
        split = split_front_matter(read(path))
        if split is None:
            problems.append(f"  {relative}: missing or unterminated front matter")
            continue
        _, body = split
        values = front_matter_values(path)
        assert values is not None
        missing = [key for key in FRONT_MATTER_KEYS if not values.get(key)]
        if missing:
            problems.append(f"  {relative}: missing {missing}")
            continue
        if not ISO_DATE_RE.fullmatch(values["date"]):
            problems.append(f"  {relative}: date must be YYYY-MM-DD")
        if len(values["summary"]) > SUMMARY_MAX:
            problems.append(
                f"  {relative}: summary is {len(values['summary'])} chars "
                f"(max {SUMMARY_MAX})"
            )
        heading = re.search(r"^# (.+)$", body, re.MULTILINE)
        if heading is None:
            problems.append(f"  {relative}: missing H1")
        elif heading.group(1).strip() != values["title"]:
            problems.append(
                f"  {relative}: title {values['title']!r} does not match H1 "
                f"{heading.group(1).strip()!r}"
            )
    assert not problems, "Front matter problems:\n" + "\n".join(problems)


def test_front_matter_matches_document_metadata() -> None:
    problems: list[str] = []
    for path in sorted(markdown_files(DOCS)):
        relative = path.relative_to(REPO_ROOT).as_posix()
        split = split_front_matter(read(path))
        if split is None:
            continue
        _, body = split
        values = front_matter_values(path)
        assert values is not None
        head = body[:3000]
        date_line = re.search(r"^- \*\*Date:\*\*\s*(.+)$", head, re.MULTILINE)
        if date_line:
            date = re.search(r"\b(\d{4}-\d{2}-\d{2})\b", date_line.group(1))
            if date and date.group(1) != values["date"]:
                problems.append(
                    f"  {relative}: front matter date {values['date']} != "
                    f"Date line {date.group(1)}"
                )
        if path.parent == DECISIONS and path.name != "README.md":
            status_line = re.search(
                r"^- \*\*Status:\*\*\s*(.+)$", head, re.MULTILINE
            )
            if status_line:
                word = re.match(r"[A-Za-z]+", status_line.group(1))
                if word and word.group(0).casefold() != values["status"].casefold():
                    problems.append(
                        f"  {relative}: front matter status {values['status']!r} != "
                        f"Status line {word.group(0)!r}"
                    )
    assert not problems, "Front matter metadata mismatches:\n" + "\n".join(problems)


def load_docs_generator() -> ModuleType:
    """Load the stdlib-only ``scripts/generate_docs.py`` for tests."""
    path = REPO_ROOT / "scripts" / "generate_docs.py"
    spec = importlib.util.spec_from_file_location("generate_docs", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("The generate_docs script could not be loaded.")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def test_generated_documentation_is_current() -> None:
    expected = load_docs_generator().render_all()
    stale = [
        relative
        for relative, text in expected.items()
        if read(REPO_ROOT / relative) != text
    ]
    assert not stale, (
        "Generated documentation is stale: "
        + ", ".join(stale)
        + ". Run `pnpm docs:generate`."
    )


def test_docs_index_markers_are_well_formed() -> None:
    text = read(DOCS_INDEX)
    begin = "<!-- docs-index:begin -->"
    end = "<!-- docs-index:end -->"
    assert text.count(begin) == 1, "docs/README.md needs exactly one docs-index begin marker."
    assert text.count(end) == 1, "docs/README.md needs exactly one docs-index end marker."
    assert text.index(begin) < text.index(end), "docs-index markers are out of order."


def test_slice_records_are_unique_and_valid() -> None:
    records = sorted((DOCS / "tasks" / "slices").glob("*.md"))
    stems = [path.stem for path in records]
    assert len(stems) == len(set(stems)), "Slice record filenames must be unique."
    problems: list[str] = []
    for path in records:
        relative = path.relative_to(REPO_ROOT).as_posix()
        match = re.match(r"^(\d{4}-\d{2}-\d{2})-[a-z0-9-]+$", path.stem)
        if match is None:
            problems.append(f"  {relative}: expected YYYY-MM-DD-slug.md")
            continue
        values = front_matter_values(path)
        assert values is not None
        if values.get("date") != match.group(1):
            problems.append(
                f"  {relative}: filename date {match.group(1)} != front matter date "
                f"{values.get('date')}"
            )
        if not values.get("status"):
            problems.append(f"  {relative}: missing status")
        for number in re.findall(r"\d{4}", values.get("adrs", "")):
            if not list((DECISIONS).glob(f"{number}-*.md")):
                problems.append(f"  {relative}: ADR {number} does not exist")
        schema = values.get("schema", "")
        if schema and not schema.isdigit():
            problems.append(f"  {relative}: schema must be numeric")
    assert not problems, "Slice record problems:\n" + "\n".join(problems)

    delivered = read(DOCS / "tasks" / "delivered-log.md")
    assert delivered.count("](slices/") == len(records), (
        "docs/tasks/delivered-log.md does not list every slice record."
    )


def test_generated_adr_counts_are_current() -> None:
    adrs = sorted(DECISIONS.glob("[0-9][0-9][0-9][0-9]-*.md"))
    assert adrs, "No ADR files found."
    first = adrs[0].name[:4]
    last = adrs[-1].name[:4]
    text = read(DECISIONS_INDEX)
    assert f"{len(adrs)} accepted records, numbered {first}–{last}" in text, (
        "docs/decisions/README.md has a stale count or range; run `pnpm docs:generate`."
    )


def test_claude_md_has_no_hardcoded_counts() -> None:
    text = read(CLAUDE)
    assert not re.search(r"ADRs?\s+0001\s*[–-]", text), (
        "CLAUDE.md must not hardcode an ADR range; link the ADR index instead."
    )
    assert not re.search(r"main schema\s+\d+", text), (
        "CLAUDE.md must not hardcode a schema number; link the Database document instead."
    )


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
