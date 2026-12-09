/**
 * The global Ctrl/Cmd+L chord: start or resume repetitions from any pane.
 *
 * The same guard as Save/Close applies: no extra modifiers, no auto-repeat, no
 * IME composition, and no AltGr (which reports Ctrl+Alt on some layouts). Plain
 * Ctrl+L is the browser address bar; the desktop webview delivers it, and the
 * command palette offers the same action for the web app.
 */

import type { KeyboardEvent as ReactKeyboardEvent } from "react";

import {
  commandShortcutInput,
  matchesCommandChord,
  type CommandShortcutInput,
} from "./saveShortcut";

export function resolveStartReviewShortcut(
  input: CommandShortcutInput,
): boolean {
  return matchesCommandChord(input, "l");
}

export function isStartReviewShortcutEvent(
  event: ReactKeyboardEvent | KeyboardEvent,
): boolean {
  return resolveStartReviewShortcut(commandShortcutInput(event));
}
