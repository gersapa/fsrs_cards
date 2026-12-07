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

export type CardActionsItemKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

/**
 * The next enabled menu entry, wrapping at both ends.
 *
 * `current` is the focused entry's index in DOM order, or -1 when focus is not
 * on an entry yet. Space and Enter activation stays with the native button.
 */
export function nextCardActionsItemIndex(
  current: number,
  count: number,
  key: CardActionsItemKey,
): number | null {
  if (count <= 0) {
    return null;
  }
  if (key === "Home") {
    return 0;
  }
  if (key === "End") {
    return count - 1;
  }
  if (current < 0) {
    return key === "ArrowDown" ? 0 : count - 1;
  }
  const delta = key === "ArrowDown" ? 1 : -1;
  return (current + delta + count) % count;
}
