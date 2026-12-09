/**
 * Product-wide command chords.
 *
 * Ctrl/Cmd+S saves and Ctrl/Cmd+W closes; the same guard also recognizes
 * Ctrl/Cmd+L for starting or resuming repetitions. Each editor or window
 * handles the chord while its own surface owns focus; the workbench uses the
 * save predicate only to keep the browser's Save Page dialog out of the app.
 * AltGr reports Ctrl+Alt on some layouts, so that combination is never a
 * shortcut.
 */

import type { KeyboardEvent as ReactKeyboardEvent } from "react";

export interface CommandShortcutInput {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  altGraph?: boolean;
}

export function matchesCommandChord(
  input: CommandShortcutInput,
  key: string,
): boolean {
  if (input.repeat || input.isComposing || input.altGraph) {
    return false;
  }
  if (!(input.ctrlKey || input.metaKey)) {
    return false;
  }
  if (input.altKey || input.shiftKey) {
    return false;
  }
  return input.key.toLowerCase() === key;
}

export function resolveSaveShortcut(input: CommandShortcutInput): boolean {
  return matchesCommandChord(input, "s");
}

export function resolveCloseShortcut(input: CommandShortcutInput): boolean {
  return matchesCommandChord(input, "w");
}

export function commandShortcutInput(
  event: ReactKeyboardEvent | KeyboardEvent,
): CommandShortcutInput {
  const native = "nativeEvent" in event ? event.nativeEvent : event;
  return {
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
  };
}

/** The same predicates for a React or native keyboard event. */
export function isSaveShortcutEvent(
  event: ReactKeyboardEvent | KeyboardEvent,
): boolean {
  return resolveSaveShortcut(commandShortcutInput(event));
}

export function isCloseShortcutEvent(
  event: ReactKeyboardEvent | KeyboardEvent,
): boolean {
  return resolveCloseShortcut(commandShortcutInput(event));
}
