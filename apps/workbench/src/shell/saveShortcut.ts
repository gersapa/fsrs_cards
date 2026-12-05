/**
 * Ctrl/Cmd+S is the product-wide save chord.
 *
 * Each editor handles it while its own surface owns focus; the workbench uses
 * the same predicate only to keep the browser's Save Page dialog out of the
 * app. AltGr reports Ctrl+Alt on some layouts, so that combination is never a
 * save.
 */

import type { KeyboardEvent as ReactKeyboardEvent } from "react";

export interface SaveShortcutInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  altGraph?: boolean;
}

export function resolveSaveShortcut(input: SaveShortcutInput): boolean {
  if (input.repeat || input.isComposing || input.altGraph) {
    return false;
  }
  if (!(input.ctrlKey || input.metaKey)) {
    return false;
  }
  if (input.altKey || input.shiftKey) {
    return false;
  }
  return input.key.toLowerCase() === "s";
}

/** The same predicate for a React or native keyboard event. */
export function isSaveShortcutEvent(
  event: ReactKeyboardEvent | KeyboardEvent,
): boolean {
  const native = "nativeEvent" in event ? event.nativeEvent : event;
  return resolveSaveShortcut({
    key: event.key,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    repeat: event.repeat,
    isComposing: native.isComposing,
    altGraph:
      typeof native.getModifierState === "function"
        ? native.getModifierState("AltGraph")
        : false,
  });
}
