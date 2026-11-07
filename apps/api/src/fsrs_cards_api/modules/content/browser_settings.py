"""Per-user app preferences for the Browser panel.

The values are app-owned preferences, not ``fsrs_core`` settings. A missing row
means "use the defaults"; the settings API exposes the effective values and the
workbench applies them when the Browser opens.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

DEFAULT_BROWSER_EDITOR_OPEN = False


@dataclass(frozen=True, slots=True)
class BrowserSettings:
    editor_open: bool


@dataclass(frozen=True, slots=True)
class BrowserSettingsPatch:
    editor_open: bool | None = None


DEFAULT_BROWSER_SETTINGS = BrowserSettings(
    editor_open=DEFAULT_BROWSER_EDITOR_OPEN,
)


def merge_browser_settings(
    base: BrowserSettings,
    patch: BrowserSettingsPatch,
) -> BrowserSettings:
    return replace(
        base,
        editor_open=(
            base.editor_open if patch.editor_open is None else patch.editor_open
        ),
    )
