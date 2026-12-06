"""Generate the documentation indexes and delivered log.

Stdlib only and deterministic: sort every input. The generated files never read the
clock; ``--audit`` reads it only for its age report. Run with ``--check`` to compare
without writing; a stale file exits nonzero with a diff.
"""

from __future__ import annotations

import difflib
import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
DOCS = REPO_ROOT / "docs"
DECISIONS = DOCS / "decisions"
SLICES = DOCS / "tasks" / "slices"
DOCS_INDEX = DOCS / "README.md"
DECISIONS_INDEX = DECISIONS / "README.md"
DELIVERED_LOG = DOCS / "tasks" / "delivered-log.md"
ARCHIVE = DOCS / "archive"
ARCHIVE_INDEX = ARCHIVE / "README.md"

BEGIN_MARKER = "<!-- docs-index:begin -->"
END_MARKER = "<!-- docs-index:end -->"
FRONT_MATTER_RE = re.compile(r"^---\n(.*?)\n---\n", re.DOTALL)
FIELD_RE = re.compile(r"^([a-z_]+):\s*(.+)$")
ADR_FILE_RE = re.compile(r"^(\d{4})-(.+)\.md$")
ADR_TITLE_PREFIX_RE = re.compile(r"^(?:ADR\s+)?\d{4}\s*[—–-]\s*")

DELIVERED_TITLE = "Delivered Slice Log"
DELIVERED_SUMMARY = (
    "Append-only delivery records for work delivered under the workstream policy."
)
ARCHIVE_TITLE = "Documentation Archive"
ARCHIVE_SUMMARY = (
    "Historical plans, handoffs, and closed work records; read only when tracing an "
    "earlier decision."
)
ARCHIVE_FALLBACK_DATE = "2026-12-05"

# Living references stay current and must fit the budget; archive, ADRs, and slice
# records are exempt because they are historical or append-only.
LIVING_DOC_MAX_LINES = 1000


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def split_front_matter(path: Path) -> tuple[dict[str, str], str]:
    text = read_text(path)
    match = FRONT_MATTER_RE.match(text)
    if match is None:
        raise ValueError(f"{path.relative_to(REPO_ROOT)}: missing YAML front matter")
    values: dict[str, str] = {}
    for line in match.group(1).splitlines():
        field = FIELD_RE.match(line)
        if field is None:
            raise ValueError(
                f"{path.relative_to(REPO_ROOT)}: invalid front matter line {line!r}"
            )
        key, raw = field.groups()
        value = json.loads(raw)
        if not isinstance(value, str):
            raise ValueError(
                f"{path.relative_to(REPO_ROOT)}: front matter {key} must be a string"
            )
        values[key] = value
    return values, text[match.end() :]


def metadata(path: Path) -> dict[str, str]:
    values, _ = split_front_matter(path)
    for key in ("title", "summary", "status", "date"):
        if not values.get(key):
            raise ValueError(f"{path.relative_to(REPO_ROOT)}: missing front matter {key}")
    return values


def adr_records() -> list[dict[str, str]]:
    records: list[dict[str, str]] = []
    for path in sorted(DECISIONS.glob("[0-9][0-9][0-9][0-9]-*.md")):
        match = ADR_FILE_RE.match(path.name)
        if match is None:
            continue
        values = metadata(path)
        title = ADR_TITLE_PREFIX_RE.sub("", values["title"]).strip()
        records.append(
            {
                "number": match.group(1),
                "filename": path.name,
                "title": title,
                "date": values["date"],
                "status": values["status"],
            }
        )
    return records


def slice_records() -> list[dict[str, object]]:
    records: list[dict[str, object]] = []
    for path in sorted(SLICES.glob("*.md")):
        values = metadata(path)
        records.append(
            {
                "path": path,
                "title": values["title"],
                "summary": values["summary"],
                "status": values["status"],
                "date": values["date"],
                "adrs": values.get("adrs", ""),
                "schema": values.get("schema", ""),
            }
        )
    return records


def delivered_metadata() -> dict[str, str]:
    records = slice_records()
    latest = max((str(record["date"]) for record in records), default="2026-11-13")
    return {
        "title": DELIVERED_TITLE,
        "summary": DELIVERED_SUMMARY,
        "status": "Active",
        "date": latest,
    }


def archive_records() -> list[tuple[Path, dict[str, str]]]:
    records: list[tuple[Path, dict[str, str]]] = []
    for path in sorted(ARCHIVE.glob("*.md")):
        if path == ARCHIVE_INDEX:
            continue
        records.append((path, metadata(path)))
    return records


def living_document_paths() -> list[Path]:
    generated = {DOCS_INDEX, DECISIONS_INDEX, DELIVERED_LOG, ARCHIVE_INDEX}
    excluded = (DECISIONS, ARCHIVE, SLICES)
    paths: list[Path] = []
    for path in sorted(DOCS.rglob("*.md")):
        if path in generated:
            continue
        if any(directory in path.parents for directory in excluded):
            continue
        paths.append(path)
    return paths


def audit_report(today: date) -> list[str]:
    lines = [f"Documentation audit - {today.isoformat()}", ""]

    over_budget: list[str] = []
    for path in living_document_paths():
        count = len(read_text(path).splitlines())
        if count > LIVING_DOC_MAX_LINES:
            over_budget.append(
                f"  {path.relative_to(REPO_ROOT).as_posix()}: {count} lines "
                f"(cap {LIVING_DOC_MAX_LINES})"
            )
    lines.append(f"Living docs over {LIVING_DOC_MAX_LINES} lines:")
    lines.extend(over_budget or ["  none"])
    lines.append("")

    cutoff = today - timedelta(days=30)
    candidates: list[str] = []
    for path in sorted((DOCS / "tasks").rglob("*.md")):
        if SLICES in path.parents or path == DELIVERED_LOG:
            continue
        values = metadata(path)
        if values["status"].lower() not in {"plan", "complete", "delivered"}:
            continue
        try:
            document_date = date.fromisoformat(values["date"])
        except ValueError:
            continue
        if document_date < cutoff:
            candidates.append(
                f"  {path.relative_to(REPO_ROOT).as_posix()} — "
                f"{values['status']}, {values['date']}"
            )
    lines.append("Archive candidates (plan/complete/delivered, older than 30 days):")
    lines.extend(candidates or ["  none"])
    lines.append("")

    archived = [
        path for path in ARCHIVE.rglob("*.md") if path != ARCHIVE_INDEX
    ]
    total_bytes = sum(path.stat().st_size for path in archived)
    lines.append(f"Archive: {len(archived)} records, {total_bytes:,} bytes.")
    return lines


def render_decisions_index() -> str:
    records = adr_records()
    if not records:
        raise ValueError("no ADR files found")
    count = len(records)
    first = records[0]["number"]
    last = records[-1]["number"]
    latest = max(record["date"] for record in records)
    summary = f"Index of every architecture decision record, numbered {first}–{last}."
    lines = [
        "---",
        f"title: {json.dumps('Architecture Decision Records', ensure_ascii=False)}",
        f"summary: {json.dumps(summary, ensure_ascii=False)}",
        f"status: {json.dumps('Active', ensure_ascii=False)}",
        f"date: {json.dumps(latest, ensure_ascii=False)}",
        "---",
        "",
        "# Architecture Decision Records",
        "",
        f"- **Status:** {count} accepted records, numbered {first}–{last}; this page indexes every ADR.",
        f"- **Date:** {latest}",
        "",
        "Accepted ADRs are historical. Do not edit an accepted record to change its meaning; write a",
        "new ADR that supersedes or amends it, and update this index. The record itself remains the",
        "authority for its decision, status, and supersession history.",
        "",
        "## Index",
        "",
        "| ADR | Decision |",
        "|---|---|",
    ]
    for record in records:
        lines.append(
            f'| {record["number"]} | [{record["title"]}]({record["filename"]}) |'
        )
    lines += [
        "",
        "## Adding a decision",
        "",
        "1. Copy the structure of a recent ADR: H1 `# NNNN — Title`, `**Status:**`, `**Date:**`,",
        "   then `## Context`, `## Decision`, and `## Consequences`, with the same front matter.",
        "2. Use the next four-digit number and a kebab-case filename.",
        "3. Run `pnpm docs:generate` to add the index row.",
        "4. Run `cd apps/api && uv run pytest tests/architecture/test_documentation.py`.",
        "",
    ]
    return "\n".join(lines)


def render_delivered_log() -> str:
    values = delivered_metadata()
    records = sorted(
        slice_records(),
        key=lambda record: (str(record["date"]), str(record["path"])),
        reverse=True,
    )
    lines = [
        "---",
        f"title: {json.dumps(values['title'], ensure_ascii=False)}",
        f"summary: {json.dumps(values['summary'], ensure_ascii=False)}",
        f"status: {json.dumps(values['status'], ensure_ascii=False)}",
        f"date: {json.dumps(values['date'], ensure_ascii=False)}",
        "---",
        "",
        f"# {values['title']}",
        "",
        f"- **Status:** {len(records)} delivery records; newest first.",
        f"- **Date:** {values['date']}",
        "",
        "Append-only: add a new file under `tasks/slices/`; never edit a delivered record.",
        "",
    ]
    if records:
        lines += ["| Date | Slice | Status | ADRs | Schema |", "|---|---|---|---|---|"]
        for record in records:
            path = Path(str(record["path"]))
            lines.append(
                f'| {record["date"]} | [{record["title"]}](slices/{path.name}) '
                f'| {record["status"]} | {record["adrs"] or "—"} '
                f'| {record["schema"] or "—"} |'
            )
    else:
        lines.append("No delivery records yet.")
    lines.append("")
    return "\n".join(lines)


def doc_line(
    path: Path,
    values: dict[str, str] | None = None,
    base: Path = DOCS,
) -> str:
    relative = path.relative_to(base).as_posix()
    values = values or metadata(path)
    return f'- [{values["title"]}]({relative}) — {values["summary"]}'


def render_archive_index() -> str:
    records = archive_records()
    latest = max(
        (values["date"] for _, values in records), default=ARCHIVE_FALLBACK_DATE
    )
    count = len(records)
    lines = [
        "---",
        f'title: "{ARCHIVE_TITLE}"',
        f'summary: "{ARCHIVE_SUMMARY}"',
        'status: "Active"',
        f'date: "{latest}"',
        "---",
        "",
        f"# {ARCHIVE_TITLE}",
        "",
        f"- **Status:** {count} archived record{'s' if count != 1 else ''}; historical "
        "and read-only.",
        f"- **Date:** {latest}",
        "",
        "Read these only when tracing an earlier decision. Active work lives in the",
        "[slice roadmap](../tasks/slice-roadmap.md) and the owning documents.",
        "",
        "## Archived records",
        "",
    ]
    ordered = sorted(
        records, key=lambda item: (item[1]["date"], item[0].name), reverse=True
    )
    lines.extend(doc_line(path, values, base=ARCHIVE) for path, values in ordered)
    lines.append("")
    return "\n".join(lines)


def docs_index_region() -> str:
    product = [DOCS / "product" / "PROJECT_BRIEF.md"]
    process = [
        DOCS / "SDLC-GOVERNANCE.md",
        DOCS / "PROJECT-INITIALIZATION-REPORT.md",
        DOCS / "testing.md",
        DOCS / "tasks" / "slice-roadmap.md",
        DOCS / "tasks" / "ownership.md",
        DELIVERED_LOG,
        DOCS / "tasks" / "ai-assistant-roadmap.md",
    ]
    # Task documents added outside the curated list still belong in the index.
    known = set(process)
    process += sorted(
        path
        for path in [
            *(DOCS / "tasks").glob("*.md"),
            *(DOCS / "tasks" / "handoffs").glob("*.md"),
        ]
        if path not in known
    )
    architecture = sorted((DOCS / "architecture").glob("*.md"))
    help_topics = sorted((DOCS / "help").glob("*.md"))
    slices = sorted(
        slice_records(),
        key=lambda record: (str(record["date"]), str(record["path"])),
        reverse=True,
    )
    adrs = adr_records()
    first = adrs[0]["number"] if adrs else "0001"
    last = adrs[-1]["number"] if adrs else "0001"
    lines = ["## Product and process", ""]
    for path in product + process:
        if path == DELIVERED_LOG:
            lines.append(doc_line(path, delivered_metadata()))
        else:
            lines.append(doc_line(path))
    lines += ["", "## Architecture", ""]
    lines.extend(doc_line(path) for path in architecture)
    lines += [
        "",
        "## Decisions",
        "",
        f"- [ADR index](decisions/README.md) — {len(adrs)} accepted records, "
        f"numbered {first}–{last}.",
        "",
        "## Online help",
        "",
    ]
    lines.extend(doc_line(path) for path in help_topics)
    lines += [
        "",
        "## Contracts and operations",
        "",
        "- [OpenAPI snapshot](contracts/openapi.v1.json) — the committed API contract and "
        "source of the generated TypeScript client. Never hand-edit.",
        "- [`deploy/README.md`](../deploy/README.md) — hosted deployment, environment "
        "variables, and PostgreSQL operations.",
        "",
        "## Slice records",
        "",
    ]
    if slices:
        for record in slices:
            path = Path(str(record["path"]))
            lines.append(
                f'- [{record["title"]}](tasks/slices/{path.name}) — {record["summary"]}'
            )
    else:
        lines.append("No slice records yet.")
    lines += [
        "",
        "## Archive",
        "",
        f"- [Documentation Archive](archive/README.md) — {ARCHIVE_SUMMARY}",
    ]
    lines.append("")
    return "\n".join(lines)


def render_docs_index() -> str:
    text = read_text(DOCS_INDEX)
    if text.count(BEGIN_MARKER) != 1 or text.count(END_MARKER) != 1:
        raise ValueError("docs/README.md must contain exactly one docs-index marker pair")
    begin = text.find(BEGIN_MARKER)
    end = text.find(END_MARKER)
    if begin < 0 or end < begin:
        raise ValueError("docs/README.md has the docs-index markers out of order")
    head = text[: begin + len(BEGIN_MARKER)]
    tail = text[end:]
    return head + "\n\n" + docs_index_region() + "\n" + tail


def render_all() -> dict[str, str]:
    return {
        "docs/decisions/README.md": render_decisions_index(),
        "docs/README.md": render_docs_index(),
        "docs/tasks/delivered-log.md": render_delivered_log(),
        "docs/archive/README.md": render_archive_index(),
    }


def main(argv: list[str]) -> int:
    if "--audit" in argv:
        print("\n".join(audit_report(date.today())))
        return 0
    check = "--check" in argv
    expected = render_all()
    if check:
        stale: list[str] = []
        for relative, text in expected.items():
            path = REPO_ROOT / relative
            actual = read_text(path) if path.exists() else ""
            if actual == text:
                continue
            stale.append(relative)
            diff = difflib.unified_diff(
                actual.splitlines(),
                text.splitlines(),
                fromfile=f"{relative} (on disk)",
                tofile=f"{relative} (generated)",
                lineterm="",
            )
            print("\n".join(diff))
        if stale:
            print(
                "Stale generated documentation: "
                + ", ".join(stale)
                + "\nRun `pnpm docs:generate`."
            )
            return 1
        print("Documentation is current.")
        return 0
    for relative, text in expected.items():
        path = REPO_ROOT / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        newline = "\r\n" if path.exists() and b"\r\n" in path.read_bytes() else "\n"
        path.write_bytes(text.replace("\n", newline).encode("utf-8"))
        print(f"wrote {relative}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
