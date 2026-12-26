"""Mechanical help-coverage guards for the workbench.

These checks cannot judge whether a help page is well written, but they catch
the two failures that are easy to miss: a help topic with no in-app entry, and a
new panel or action menu that was never assigned to a help topic.
"""

from __future__ import annotations

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[4]
WORKBENCH = REPO_ROOT / "apps/workbench/src"
HELP_TS = WORKBENCH / "shell/help.ts"

# Every panel directory must have a help owner. "Covered by" panels are entry or
# summary screens whose help lives in a broader guide.
PANEL_TOPICS: dict[str, str] = {
    "assistantInbox": "assistant",
    "browse": "browse",
    "browser": "browse",
    "deckOptions": "decks",
    "deckSummary": "decks",
    "documents": "documents",
    "documentsBrowser": "documents",
    "documentsRead": "documents",
    "revisionSimulator": "revision-simulator",
    "revisionScheduler": "revision-simulator",
    "graphicsStatistics": "graphics-statistics",
    "fsrsStats": "fsrs-stats",
    "history": "history",
    "media": "media",
    "notes": "note-editor",
    "noteTypes": "note-types",
    "overview": "decks",
    "profiles": "profiles",
    "quickSearch": "browse",
    "recycle-bin": "recycle-bin",
    "related": "assistant",
    "review": "review",
    "settings": "settings",
    "simulation": "simulation",
    "statistics": "statistics",
    "transfer": "transfer",
    "weighted": "review",
    "welcome": "browse",
}

# User-facing action menus and the help topic that owns them. A menu may carry
# its own HelpButton/help item, or explicitly inherit the entry of a parent
# surface that does.
MENU_TOPICS: dict[str, str] = {
    "panels/browse/BrowseRowMenu.tsx": "browse",
    "panels/browse/BrowseMenuBar.tsx": "browse",
    "panels/browse/BrowseColumnMenu.tsx": "browse",
    "shell/CardActionsMenu.tsx": "review",
    "panels/review/ReviewHistoryControls.tsx": "review",
    "panels/review/ReviewPanel.tsx": "review",
    "shell/ContextualSidebar.tsx": "decks",
    "shell/deckTree/DeckTreeProvider.tsx": "decks",
    "shell/documentTree/DocumentSidebar.tsx": "documents",
    "panels/quickSearch/QuickSearchPanel.tsx": "browse",
    "panels/noteTypes/NoteTypesPanel.tsx": "note-types",
    "noteTypes/FieldsEditor.tsx": "note-types",
    "noteTypes/TemplatesEditor.tsx": "card-types",
    "shell/ExportMenu.tsx": "transfer",
    "shell/AssistantChat.tsx": "assistant",
    "panels/graphicsStatistics/GraphicsStatisticsPanel.tsx": "graphics-statistics",
    "noteEditor/ImageOcclusionEditor.tsx": "note-editor",
    "noteEditor/NoteEditor.tsx": "note-editor",
    "shell/FlagButton.tsx": "review",
}

# Shared menu primitives that carry no help of their own; each caller supplies
# the action list and its surrounding surface owns the help entry.
IGNORED_MENU_FILES: dict[str, str] = {
    "shell/ContextMenu.tsx": "shared context-menu primitive used by several surfaces",
    "shell/CardPropertiesMenu.tsx": (
        "shared card-properties menu used by NoteEditor and ReviewPanel"
    ),
    "noteTypes/CardMarkdown.tsx": (
        "rendered Markdown primitive; the string only appears in an "
        "interactive-target selector, and its callers own any menu"
    ),
}

# Menus whose help entry lives in a parent surface.
MENU_COVERED_BY: dict[str, str] = {
    # Browse and Quick Search now render their help entry through the shared
    # search row, so the menus inherit it from shell/SearchFields.tsx.
    "panels/browse/BrowseRowMenu.tsx": "shell/SearchFields.tsx",
    "panels/browse/BrowseMenuBar.tsx": "shell/SearchFields.tsx",
    "panels/browse/BrowseColumnMenu.tsx": "shell/SearchFields.tsx",
    "panels/quickSearch/QuickSearchPanel.tsx": "shell/SearchFields.tsx",
    "noteTypes/FieldsEditor.tsx": "panels/noteTypes/NoteTypesPanel.tsx",
    "noteTypes/TemplatesEditor.tsx": "panels/noteTypes/NoteTypesPanel.tsx",
    "panels/review/ReviewHistoryControls.tsx": "panels/review/ReviewPanel.tsx",
    "shell/FlagButton.tsx": "panels/review/ReviewPanel.tsx",
}


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _help_topics() -> set[str]:
    match = re.search(
        r"export type HelpTopic\s*=([\s\S]*?);",
        _read(HELP_TS),
    )
    assert match is not None, "HelpTopic union not found."
    return set(re.findall(r'"([a-z0-9-]+)"', match.group(1)))


def _topic_usages() -> set[str]:
    usages: set[str] = set()
    for path in WORKBENCH.rglob("*.tsx"):
        text = _read(path)
        usages.update(re.findall(r'topic="([a-z0-9-]+)"', text))
        # Settings categories pass the topic through a category config.
        usages.update(re.findall(r'help:\s*"([a-z0-9-]+)"', text))
    return usages


def _has_help_entry(path: Path) -> bool:
    text = _read(path)
    return "HelpButton" in text or "helpUrl(" in text


def _menu_files() -> set[str]:
    return {
        path.relative_to(WORKBENCH).as_posix()
        for path in WORKBENCH.rglob("*.tsx")
        if 'role="menu"' in _read(path)
    }


def test_every_menu_file_is_assigned_to_a_help_owner() -> None:
    unassigned = (
        _menu_files() - set(MENU_TOPICS) - set(IGNORED_MENU_FILES)
    )
    assert not unassigned, (
        "role=menu files with no help owner (add them to MENU_TOPICS or "
        "IGNORED_MENU_FILES): " + ", ".join(sorted(unassigned))
    )


def test_every_help_topic_has_an_in_app_entry() -> None:
    topics = _help_topics()
    usages = _topic_usages()
    assert topics <= usages, (
        "Help topics with no HelpButton or category entry: "
        + ", ".join(sorted(topics - usages))
    )


def test_help_topic_usages_reference_known_topics() -> None:
    topics = _help_topics()
    usages = _topic_usages()
    assert usages <= topics, (
        "HelpButton/category topics that are not in HelpTopic: "
        + ", ".join(sorted(usages - topics))
    )


def test_every_panel_is_assigned_to_a_help_topic() -> None:
    panel_dirs = {
        path.name
        for path in (WORKBENCH / "panels").iterdir()
        if path.is_dir()
    }
    missing = panel_dirs - set(PANEL_TOPICS)
    stale = set(PANEL_TOPICS) - panel_dirs
    assert not missing, "Panels not assigned a help topic: " + ", ".join(
        sorted(missing)
    )
    assert not stale, "Panel help mappings for missing panels: " + ", ".join(
        sorted(stale)
    )
    topics = _help_topics()
    unknown = set(PANEL_TOPICS.values()) - topics
    assert not unknown, "Panel help topics not in HelpTopic: " + ", ".join(
        sorted(unknown)
    )


def test_action_menus_have_a_help_owner_and_entry() -> None:
    topics = _help_topics()
    problems: list[str] = []
    for relative, topic in MENU_TOPICS.items():
        path = WORKBENCH / relative
        if not path.exists():
            problems.append(f"{relative}: file missing")
            continue
        if topic not in topics:
            problems.append(f"{relative}: unknown topic {topic}")
        owner_relative = MENU_COVERED_BY.get(relative, relative)
        owner = WORKBENCH / owner_relative
        if not owner.exists():
            problems.append(f"{relative}: help owner {owner_relative} missing")
        elif not _has_help_entry(owner):
            problems.append(
                f"{relative}: no HelpButton/helpUrl in itself or {owner_relative}"
            )
    assert not problems, "Action-menu help coverage:\n" + "\n".join(problems)
