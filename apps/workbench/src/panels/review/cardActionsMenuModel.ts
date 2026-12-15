/**
 * Pure model for the Review card-actions tab strip.
 *
 * The strip is a fixed four-tab group, so the order and the keyboard wrap rules
 * live here and are unit tested without rendering the menu.
 */

export type CardActionsTab = "card" | "note" | "deck" | "media";

export interface CardActionsTabDefinition {
  id: CardActionsTab;
  label: string;
}

export const CARD_ACTION_TABS: readonly CardActionsTabDefinition[] = [
  { id: "card", label: "Card" },
  { id: "note", label: "Note" },
  { id: "deck", label: "Deck" },
  { id: "media", label: "Media" },
];

export function cardActionsTabIndex(tab: CardActionsTab): number {
  return CARD_ACTION_TABS.findIndex((entry) => entry.id === tab);
}

/** The next tab, wrapping at both ends. */
export function nextCardActionsTab(
  current: CardActionsTab,
  delta: 1 | -1,
): CardActionsTab {
  const count = CARD_ACTION_TABS.length;
  const index = cardActionsTabIndex(current);
  const next = ((index < 0 ? 0 : index) + delta + count) % count;
  return CARD_ACTION_TABS[next]?.id ?? "card";
}

/** The first or last tab, for Home and End. */
export function edgeCardActionsTab(edge: "first" | "last"): CardActionsTab {
  if (edge === "first") {
    return CARD_ACTION_TABS[0]?.id ?? "card";
  }
  return CARD_ACTION_TABS[CARD_ACTION_TABS.length - 1]?.id ?? "card";
}

/**
 * Single-letter access keys for the Card tab's main view. They only resolve
 * while the menu is open, so a bare letter never reaches the card surface.
 */
export type CardActionMnemonic = "undo" | "bury" | "skip" | "reschedule";

export const CARD_ACTION_MNEMONICS: Readonly<
  Record<CardActionMnemonic, string>
> = {
  undo: "u",
  bury: "b",
  skip: "s",
  reschedule: "r",
};

const CARD_ACTION_MNEMONIC_ORDER: readonly CardActionMnemonic[] = [
  "undo",
  "bury",
  "skip",
  "reschedule",
];

export interface CardActionMnemonicInput {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  altGraph?: boolean;
  defaultPrevented?: boolean;
}

export type CardActionMnemonicAvailability = Readonly<
  Record<CardActionMnemonic, boolean>
>;

/**
 * Which keys the open menu currently offers. Undo needs a grade to remove,
 * reschedule is disabled for new cards, and skip can be unavailable in modes
 * that hold a fixed local queue (Cram); bury is always available.
 */
export function cardActionMnemonicAvailability(
  undoLabel: string | null,
  cardState: number,
  skipAvailable = true,
): CardActionMnemonicAvailability {
  return {
    undo: undoLabel !== null,
    bury: true,
    skip: skipAvailable,
    reschedule: cardState !== 0,
  };
}

/**
 * The action whose access key this event carries, or null. Modifier chords,
 * key repeat, composition, and an already-handled event never act; a disabled
 * action has no key even though its letter is known.
 */
export function resolveCardActionMnemonic(
  input: CardActionMnemonicInput,
  available: CardActionMnemonicAvailability,
): CardActionMnemonic | null {
  if (
    input.defaultPrevented ||
    input.repeat ||
    input.isComposing ||
    input.altGraph ||
    input.altKey ||
    input.ctrlKey ||
    input.metaKey ||
    input.shiftKey
  ) {
    return null;
  }
  const letter = input.key.toLowerCase();
  const action = CARD_ACTION_MNEMONIC_ORDER.find(
    (candidate) => CARD_ACTION_MNEMONICS[candidate] === letter,
  );
  if (action === undefined || !available[action]) {
    return null;
  }
  return action;
}

export interface MnemonicLabelParts {
  before: string;
  match: string;
  after: string;
}

/**
 * Splits a label around its first case-insensitive occurrence of the access
 * key so the caller can underline just that character. Null when the label
 * does not contain the letter.
 */
export function splitMnemonicLabel(
  label: string,
  letter: string,
): MnemonicLabelParts | null {
  if (letter.length === 0) {
    return null;
  }
  const index = label.toLowerCase().indexOf(letter.toLowerCase());
  if (index < 0) {
    return null;
  }
  return {
    before: label.slice(0, index),
    match: label.slice(index, index + 1),
    after: label.slice(index + 1),
  };
}

export type CardActionsRowKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

/**
 * The next row in the menu. Row -1 is the tab strip above the panel; rows
 * `0..count-1` are the enabled entries of the active tab. Up and Down wrap
 * through the tab strip, and Home always returns to it. Space and Enter
 * activation stays with the native button.
 */
export function nextCardActionsRowIndex(
  current: number,
  count: number,
  key: CardActionsRowKey,
): number {
  if (key === "Home") {
    return -1;
  }
  if (key === "End") {
    return count > 0 ? count - 1 : -1;
  }
  if (count <= 0) {
    return -1;
  }
  const total = count + 1;
  const position = current < 0 ? 0 : current + 1;
  const delta = key === "ArrowDown" ? 1 : -1;
  return (((position + delta) % total) + total) % total - 1;
}
