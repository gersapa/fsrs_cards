/**
 * Browse keyboard shortcuts.
 *
 * Only chords the browser does not reserve are bound. Anki's Ctrl+D/E/J/K/P/N/
 * Shift+A/Shift+I/Shift+N and Ctrl+1-7 are remapped to Alt-safe chords or left
 * to the menu; the differences are documented in the Browse help topic and
 * ADR 0078.
 */

import type { BrowseMenuActionId } from "./browseMenuModel";

export interface BrowseShortcutInput {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  /** AltGraph reports both Ctrl and Alt on some layouts. */
  altGraph?: boolean;
  target?: Element | null;
}

const EDITABLE_SELECTOR =
  "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], [role='menubar']";

function isEditable(target: Element | null | undefined): boolean {
  return target?.closest(EDITABLE_SELECTOR) != null;
}

/** Map a keydown to a Browse menu action, or `null` when it is not ours. */
export function resolveBrowseShortcut(
  input: BrowseShortcutInput,
): BrowseMenuActionId | null {
  if (input.repeat || input.isComposing || input.altGraph) {
    return null;
  }
  if (isEditable(input.target)) {
    return null;
  }
  const command = input.ctrlKey || input.metaKey;
  if (!command) {
    return null;
  }
  const key = input.key.toLowerCase();

  if (input.altKey) {
    if (input.shiftKey) {
      if (key === "t") {
        return "tags-remove";
      }
      return null;
    }
    switch (key) {
      case "s":
        return "invert-selection";
      case "k":
        return "mark-toggle";
      case "t":
        return "tags-add";
      case "d":
        return "deck-change";
      case "j":
        return "suspend-toggle";
      case "b":
        return "bury-toggle";
      case "i":
        return "card-info";
      case "h":
        return "help-guide";
      default:
        break;
    }
    const digit = /^(?:Digit|Numpad)([1-6])$/.exec(input.code);
    if (digit?.[1]) {
      return `flag:${Number(digit[1])}` as BrowseMenuActionId;
    }
    return null;
  }

  if (input.shiftKey) {
    switch (key) {
      case "f":
        return "go-filter";
      case "l":
        return "go-card-list";
      default:
        return null;
    }
  }

  if (key === "f") {
    return "search-focus";
  }
  return null;
}

/** Rows shown in the Keyboard Shortcuts dialog. */
export const BROWSE_SHORTCUT_ROWS: Array<{ keys: string; action: string }> = [
  { keys: "↑ / ↓", action: "Move focus and select a row" },
  { keys: "Shift+↑ / Shift+↓", action: "Extend the selection" },
  { keys: "Ctrl+↑ / Ctrl+↓", action: "Move focus without selecting" },
  { keys: "Home / End", action: "First / last card on the page" },
  { keys: "Page Up / Page Down", action: "Move by a page" },
  { keys: "Space", action: "Toggle the focused row" },
  { keys: "Enter", action: "Open the row in the card editor" },
  { keys: "Escape", action: "Clear the selection / close a menu" },
  { keys: "Ctrl+A", action: "Select the page" },
  { keys: "Delete", action: "Delete the selected notes" },
  { keys: "Shift+F10", action: "Open the row actions menu" },
  { keys: "Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y", action: "Undo / redo a drag update" },
  { keys: "Ctrl+F", action: "Focus the search box" },
  { keys: "Ctrl+Shift+F", action: "Focus the sidebar filter" },
  { keys: "Ctrl+Shift+L", action: "Focus the card list" },
  { keys: "Ctrl+Alt+S", action: "Invert the selection" },
  { keys: "Ctrl+Alt+K", action: "Mark or unmark the selected notes" },
  { keys: "Ctrl+Alt+T / Ctrl+Alt+Shift+T", action: "Add / remove tags" },
  { keys: "Ctrl+Alt+D", action: "Change deck" },
  { keys: "Ctrl+Alt+J", action: "Suspend or unsuspend the selected cards" },
  { keys: "Ctrl+Alt+B", action: "Bury or unbury the selected cards" },
  { keys: "Ctrl+Alt+1…6", action: "Set a flag on the selected cards" },
  { keys: "Ctrl+Alt+I", action: "Card info" },
  { keys: "Ctrl+Alt+H", action: "Open this help page" },
  { keys: "Ctrl+K", action: "Command palette" },
];
