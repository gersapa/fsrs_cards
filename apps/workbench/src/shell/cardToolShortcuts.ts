/**
 * Keyboard resolution for the card tool trio: Flags (F), Card properties (P),
 * and Card actions (M). Each letter also works with Alt when the plain key is
 * owned by typing, the image-occlusion canvas, or a Review rating key.
 */

export type CardTool = "flags" | "properties" | "actions" | "stats";

/** The three menus; stats is a separate toggle. */
export type CardMenuTool = Exclude<CardTool, "stats">;

export interface CardToolShortcutInput {
  key: string;
  /** Physical key, used when `key` is layout-specific (macOS Option+P is "π"). */
  code?: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  /** An IME composition keeps every key. */
  isComposing?: boolean;
  /** AltGr reports Ctrl+Alt on many layouts. */
  altGraph?: boolean;
  defaultPrevented?: boolean;
}

export interface CardToolShortcutContext {
  /** Typing, the occlusion canvas, or a rating key owns the plain letter. */
  plainUnavailable?: boolean;
  /** A dialog or menu outside the trio is open. */
  otherOverlayOpen?: boolean;
  /** The trio menu that is already open, if any. */
  openTool?: CardMenuTool | null;
}

export interface CardToolShortcut {
  tool: CardTool;
  alt: boolean;
}

const CODE_TOOLS: Record<string, CardTool> = {
  KeyF: "flags",
  KeyP: "properties",
  KeyM: "actions",
  KeyS: "stats",
};

/** Map a single typed letter to its tool, without considering modifiers. */
export function cardToolForLetter(value: string): CardTool | null {
  switch (value.toLowerCase()) {
    case "f":
      return "flags";
    case "p":
      return "properties";
    case "m":
      return "actions";
    case "s":
      return "stats";
    default:
      return null;
  }
}

/**
 * Resolve F/P/M for a card surface.
 *
 * A trio menu that is already open may be toggled closed by its own letter even
 * though focus is inside a `role="menu"`; any other overlay keeps every key.
 */
export function resolveCardToolShortcut(
  input: CardToolShortcutInput,
  context: CardToolShortcutContext = {},
): CardToolShortcut | null {
  if (
    input.defaultPrevented ||
    input.repeat ||
    input.isComposing ||
    input.altGraph
  ) {
    return null;
  }
  if (input.ctrlKey || input.metaKey || input.shiftKey) {
    return null;
  }
  const tool =
    cardToolForLetter(input.key) ??
    (input.code ? (CODE_TOOLS[input.code] ?? null) : null);
  if (tool === null) {
    return null;
  }
  if (context.otherOverlayOpen) {
    return null;
  }
  if (context.openTool === tool) {
    return { tool, alt: input.altKey };
  }
  // A different trio menu may be open; the host closes it and opens this one.
  // Focus sits inside that menu, so only the menu-focused target is exempt.
  if (!input.altKey && context.plainUnavailable && !context.openTool) {
    return null;
  }
  return { tool, alt: input.altKey };
}
