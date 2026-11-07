/**
 * Session History's Ctrl/Cmd+A select-all.
 *
 * The panel listens on its window, not only the table, so the shortcut works
 * from the panel header, toolbar, or background. Text entry and open
 * dialogs/menus keep the browser's native select-all. Header and toolbar
 * buttons are intentionally not excluded: selecting every row from a focused
 * toolbar button is the expected behavior.
 */
export const HISTORY_SELECT_ALL_EXCLUDE =
  "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], [role='menubar']";

const MODAL_SELECTOR = '[role="dialog"][aria-modal="true"]';

export interface HistoryShortcutInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  target?: Element | null;
  ownerDocument?: Document | null;
}

/**
 * True when the event is this panel's select-all shortcut and the focused
 * region does not own Ctrl+A itself.
 */
export function isHistorySelectAll(input: HistoryShortcutInput): boolean {
  if (
    input.defaultPrevented ||
    input.repeat ||
    input.isComposing ||
    input.altKey ||
    !(input.ctrlKey || input.metaKey) ||
    input.key.toLowerCase() !== "a"
  ) {
    return false;
  }
  if (input.target?.closest(HISTORY_SELECT_ALL_EXCLUDE)) {
    return false;
  }
  return !input.ownerDocument?.querySelector(MODAL_SELECTOR);
}
