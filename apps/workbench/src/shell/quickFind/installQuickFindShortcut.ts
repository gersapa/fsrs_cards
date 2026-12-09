/**
 * The global Quick Find shortcut (Ctrl/Cmd+F).
 *
 * The chord is owned everywhere except the Browse pane, which keeps it for its
 * own search box, and modal dialogs. The listener is installed once per
 * window, so a detached pane keeps the shortcut in its own document.
 *
 * Everything is decided by the pure resolver below; the installer only reads
 * the live document and calls back into the shell.
 */

export interface QuickFindShortcutInput {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  /** AltGr reports Ctrl+Alt on several layouts. */
  altGraph?: boolean;
  defaultPrevented?: boolean;
  /** Quick Find is already open; the chord focuses its search box. */
  quickFindOpen: boolean;
  /** The active pane in this window is Browse, which owns Ctrl+F. */
  browseActive: boolean;
  /** A modal dialog (not Quick Find) is open in this document. */
  modalOpen: boolean;
}

export type QuickFindShortcutAction = "open" | "focus";

/** Decide what Ctrl/Cmd+F does, or `null` when the key belongs elsewhere. */
export function resolveQuickFindShortcut(
  input: QuickFindShortcutInput,
): QuickFindShortcutAction | null {
  if (
    input.repeat ||
    input.isComposing ||
    input.altGraph ||
    input.defaultPrevented
  ) {
    return null;
  }
  if (!(input.ctrlKey || input.metaKey) || input.altKey || input.shiftKey) {
    return null;
  }
  const isFind =
    input.key.toLowerCase() === "f" || input.code === "KeyF";
  if (!isFind) {
    return null;
  }
  if (input.quickFindOpen) {
    return "focus";
  }
  if (input.browseActive || input.modalOpen) {
    return null;
  }
  return "open";
}

export interface InstallQuickFindShortcutOptions {
  ownerWindow: Window;
  quickFindOpen(): boolean;
  focusSearch(): void;
  open(): void;
  browseActive(): boolean;
}

/** Install the shortcut in one window; returns its uninstaller. */
export function installQuickFindShortcut(
  options: InstallQuickFindShortcutOptions,
): () => void {
  const doc = options.ownerWindow.document;
  const onKeyDown = (event: KeyboardEvent) => {
    const quickFindOpen = options.quickFindOpen();
    const modalOpen =
      !quickFindOpen &&
      doc.querySelector('[role="dialog"][aria-modal="true"]') !== null;
    const action = resolveQuickFindShortcut({
      key: event.key,
      code: event.code,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      shiftKey: event.shiftKey,
      repeat: event.repeat,
      isComposing: event.isComposing,
      altGraph: event.getModifierState?.("AltGraph") ?? false,
      defaultPrevented: event.defaultPrevented,
      quickFindOpen,
      browseActive: options.browseActive(),
      modalOpen,
    });
    if (action === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (action === "focus") {
      options.focusSearch();
    } else {
      options.open();
    }
  };
  doc.addEventListener("keydown", onKeyDown, true);
  return () => doc.removeEventListener("keydown", onKeyDown, true);
}
