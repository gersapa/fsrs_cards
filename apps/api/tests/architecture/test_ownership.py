"""Enforce the workstream ownership register (ADR 0138).

The register is the mechanism that lets independent sessions work in parallel.
This test validates active records and rejects overlapping write paths, so two
workstreams cannot silently claim the same files.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path
from textwrap import dedent

REPO_ROOT = Path(__file__).resolve().parents[4]
OWNERSHIP = REPO_ROOT / "docs" / "tasks" / "ownership.md"

FENCE_RE = re.compile(r"^\s*(```|~~~)")
RECORD_RE = re.compile(r"^### (WS-[A-Za-z0-9._-]+)\s*$", re.MULTILINE)
FIELD_RE = re.compile(r"^- \*\*(?P<key>[^*]+):\*\*\s*(?P<value>.*)$")
ITEM_RE = re.compile(r"^\s{2}- (?P<value>.+)$")
SHARED_RE = re.compile(r"^`?(?P<path>[^`]+?)`?\s+—\s+integrator:\s*(?P<name>\S.*)$")
LIST_FIELDS = {
    "Owned paths (write)",
    "Shared files needed (no write)",
    "Scoped verification",
}
ACTIVE_REQUIRED = {
    "Slice",
    "Owner",
    "Status",
    "Integrator",
    "Owned paths (write)",
    "Scoped verification",
    "Integration request",
}


@dataclass
class Workstream:
    name: str
    values: dict[str, str | list[str]] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)

    def text(self, key: str) -> str:
        value = self.values.get(key, "")
        return value if isinstance(value, str) else ""

    def items(self, key: str) -> list[str]:
        value = self.values.get(key, [])
        return value if isinstance(value, list) else []


def strip_fences(text: str) -> str:
    lines: list[str] = []
    in_fence = False
    for line in text.splitlines():
        if FENCE_RE.match(line):
            in_fence = not in_fence
            lines.append("")
            continue
        lines.append("" if in_fence else line)
    return "\n".join(lines)


def active_section(text: str) -> str:
    match = re.search(
        r"^## Active workstreams\s*$(?P<body>.*?)(?=^## |\Z)",
        strip_fences(text),
        re.MULTILINE | re.DOTALL,
    )
    assert match, "docs/tasks/ownership.md must have an Active workstreams section"
    return match.group("body")


def parse_record(name: str, block: str) -> Workstream:
    record = Workstream(name=name)
    current: str | None = None
    for line in block.splitlines():
        field_match = FIELD_RE.match(line)
        if field_match:
            current = field_match.group("key").strip()
            value = field_match.group("value").strip()
            record.values[current] = [] if current in LIST_FIELDS else value
            continue
        item_match = ITEM_RE.match(line)
        if item_match and current in LIST_FIELDS:
            items = record.values[current]
            if isinstance(items, list):
                items.append(item_match.group("value").strip())
            continue
        if line.strip() and current is not None and current not in LIST_FIELDS:
            # A wrapped single-line field; keep the first line only.
            continue
        if not line.strip():
            current = None
    return record


def parse_records(body: str) -> list[Workstream]:
    starts = list(RECORD_RE.finditer(body))
    records: list[Workstream] = []
    for index, match in enumerate(starts):
        end = starts[index + 1].start() if index + 1 < len(starts) else len(body)
        records.append(parse_record(match.group(1), body[match.end() : end]))
    return records


def overlaps(left: str, right: str) -> bool:
    """True when two owned paths share a directory prefix."""
    a = left.split("*", 1)[0].rstrip("/")
    b = right.split("*", 1)[0].rstrip("/")
    return a == b or a.startswith(b + "/") or b.startswith(a + "/")


def validate(record: Workstream) -> list[str]:
    errors = [f"{record.name}: missing **{key}**" for key in ACTIVE_REQUIRED if key not in record.values]
    if record.text("Status") != "active":
        errors.append(
            f"{record.name}: status is {record.text('Status')!r}; active records must be "
            "'active' (move closed records to §Closed)"
        )
    for key in ("Slice", "Owner", "Integrator", "Integration request"):
        if key in record.values and not record.text(key):
            errors.append(f"{record.name}: **{key}** is empty")
    owned = record.items("Owned paths (write)")
    if not owned:
        errors.append(f"{record.name}: no owned paths")
    for path in owned:
        cleaned = path.strip("` ")
        if not cleaned or cleaned.startswith(("/", "\\", "..")):
            errors.append(f"{record.name}: owned path must be repository-relative: {path}")
    if not record.items("Scoped verification"):
        errors.append(f"{record.name}: no scoped verification")
    for shared in record.items("Shared files needed (no write)"):
        if shared.lower().strip() == "none":
            continue
        shared_match = SHARED_RE.match(shared)
        if not shared_match or not shared_match.group("name").strip():
            errors.append(
                f"{record.name}: shared file needs '`path` — integrator: <name>': {shared}"
            )
    return errors


def test_active_records_are_valid() -> None:
    records = parse_records(active_section(OWNERSHIP.read_text(encoding="utf-8")))
    errors = [message for record in records for message in validate(record)]
    assert not errors, "\n".join(errors)


def test_active_owned_paths_do_not_overlap() -> None:
    records = parse_records(active_section(OWNERSHIP.read_text(encoding="utf-8")))
    errors: list[str] = []
    for index, left in enumerate(records):
        for right in records[index + 1 :]:
            for owned_left in left.items("Owned paths (write)"):
                for owned_right in right.items("Owned paths (write)"):
                    if overlaps(owned_left, owned_right):
                        errors.append(
                            f"{left.name} owns {owned_left!r}, which overlaps "
                            f"{right.name}'s {owned_right!r}"
                        )
    assert not errors, "\n".join(errors)


def test_parser_accepts_a_complete_record() -> None:
    sample = dedent(
        """
### WS-2026-11-13-example

- **Slice:** Example slice
- **Owner:** session-a
- **Status:** active
- **Integrator:** integrator-a
- **Owned paths (write):**
  - `apps/api/src/`
- **Shared files needed (no write):**
  - `package.json` — integrator: integrator-a
- **Scoped verification:**
  - `uv run pytest tests/unit`
- **Integration request:** none
"""
    )
    records = parse_records(sample)
    assert len(records) == 1
    assert validate(records[0]) == []
    assert records[0].items("Owned paths (write)") == ["`apps/api/src/`"]


def test_parser_rejects_missing_integrator_and_shared_file_owner() -> None:
    sample = dedent(
        """
### WS-2026-11-13-broken

- **Slice:** Broken slice
- **Owner:** session-b
- **Status:** integrated
- **Owned paths (write):**
  - `apps/workbench/src/`
- **Shared files needed (no write):**
  - `package.json`
- **Scoped verification:**
  - `pnpm workbench:typecheck`
- **Integration request:** none
"""
    )
    errors = validate(parse_records(sample)[0])
    assert any("missing **Integrator**" in error for error in errors)
    assert any("status is 'integrated'" in error for error in errors)
    assert any("shared file needs" in error for error in errors)


def test_overlap_detection() -> None:
    assert overlaps("apps/api/src/", "apps/api/src/fsrs_cards_api/")
    assert overlaps("docs/tasks/", "docs/tasks/ownership.md")
    assert overlaps("apps/workbench/src/panels/browse/*.tsx", "apps/workbench/src/panels/browse/")
    assert not overlaps("apps/api/src/", "apps/workbench/src/")
    assert not overlaps("apps/workbench/src/panels/browse/", "apps/workbench/src/panels/notes/")
