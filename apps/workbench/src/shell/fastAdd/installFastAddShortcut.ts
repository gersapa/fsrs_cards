/**
 * The global Quick Add chord (Ctrl/Cmd+Shift+A) and the legacy Fast Add chord
 * (Ctrl/Cmd+Alt+N).
 *
 * Ctrl/Cmd+Shift+A is primary because it produces no character: it can open
 * while a reviewer is typing, and Ctrl/Cmd+A stays native select-all. The
 * legacy chord remains for muscle memory and for browsers that reserve the
 * primary chord.
 *
 * The listener is installed once per window, so a detached pane keeps the
 * chord in its own document. Everything is decided by the pure resolver below.
 */

export interface FastAddShortcutInput {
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
  /** Quick Add is already open; the chord returns to its question field. */
  fastAddOpen: boolean;
}

export type FastAddShortcutAction = "open" | "focus";

/** Decide what the Quick Add chord does, or `null` when the key belongs elsewhere. */
export function resolveFastAddShortcut(
  input: FastAddShortcutInput,
): FastAddShortcutAction | null {
  if (
    input.repeat ||
    input.isComposing ||
    input.altGraph ||
    input.defaultPrevented
  ) {
    return null;
  }
  if (!(input.ctrlKey || input.metaKey)) {
    return null;
  }
  const key = input.key.toLowerCase();
  const isA = key === "a" || input.code === "KeyA";
  const isN = key === "n" || input.code === "KeyN";
  // Ctrl/Cmd+Shift+A opens even from a text field; the key types nothing.
  const shiftA = isA && input.shiftKey && !input.altKey;
  // Ctrl/Cmd+Alt+N is the legacy binding; it must not take a shifted chord.
  const altN = isN && input.altKey && !input.shiftKey;
  if (!shiftA && !altN) {
    return null;
  }
  return input.fastAddOpen ? "focus" : "open";
}

export interface InstallFastAddShortcutOptions {
  ownerWindow: Window;
  fastAddOpen(): boolean;
  focusQuestion(): void;
  open(): void;
}

/** Install the shortcut in one window; returns its uninstaller. */
export function installFastAddShortcut(
  options: InstallFastAddShortcutOptions,
): () => void {
  const doc = options.ownerWindow.document;
  const onKeyDown = (event: KeyboardEvent) => {
    const action = resolveFastAddShortcut({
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
      fastAddOpen: options.fastAddOpen(),
    });
    if (action === null) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (action === "focus") {
      options.focusQuestion();
    } else {
      options.open();
    }
  };
  doc.addEventListener("keydown", onKeyDown, true);
  return () => doc.removeEventListener("keydown", onKeyDown, true);
}
