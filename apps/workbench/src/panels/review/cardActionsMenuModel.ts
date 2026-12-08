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
