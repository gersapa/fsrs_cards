/**
 * The global Quick Add chord (Ctrl/Cmd+Alt+N).
 *
 * Ctrl/Cmd+Alt+N is application-scoped and avoids the chords browsers reserve
 * and the app already uses: Ctrl/Cmd+A select-all, Ctrl/Cmd+Shift+A (Chrome tab
 * search, Firefox add-ons), Ctrl/Cmd+N, and Ctrl/Cmd+Shift+N. AltGr reports
 * Ctrl+Alt on several layouts, so the resolver rejects it and never steals a
 * typed character.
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
  if (!(input.ctrlKey || input.metaKey) || input.shiftKey || !input.altKey) {
    return null;
  }
  const key = input.key.toLowerCase();
  if (key !== "n" && input.code !== "KeyN") {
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
