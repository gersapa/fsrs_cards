/**
 * Profile-local order for the Decks sidebar's four sections.
 *
 * Collapse, size, and enabled state live in `sidebarStack.ts`; order is kept
 * separately so dragging a section never rewrites that record and needs no
 * storage migration. Like the Browse sidebar's section order, this is a
 * browser-profile convenience that holds no card content.
 */

import {
  SIDEBAR_SECTION_ORDER,
  type SidebarSectionId,
} from "./sidebarStack";

export const DECK_SIDEBAR_ORDER_STORAGE = "fsrs-cards.deck-sidebar.order.v1";

export const DEFAULT_SIDEBAR_ORDER: readonly SidebarSectionId[] = [
  ...SIDEBAR_SECTION_ORDER,
];

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isSectionId(value: unknown): value is SidebarSectionId {
  return (
    typeof value === "string" &&
    (SIDEBAR_SECTION_ORDER as readonly string[]).includes(value)
  );
}

/**
 * Keeps known ids in their stored order, drops duplicates and unknown ids, and
 * appends any section a newer build added so it can never become unreachable.
 */
export function normalizeSidebarOrder(value: unknown): SidebarSectionId[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_SIDEBAR_ORDER];
  }
  const order: SidebarSectionId[] = [];
  for (const candidate of value) {
    if (isSectionId(candidate) && !order.includes(candidate)) {
      order.push(candidate);
    }
  }
  for (const id of DEFAULT_SIDEBAR_ORDER) {
    if (!order.includes(id)) {
      order.push(id);
    }
  }
  return order;
}

export function loadSidebarOrder(
  storage = storageOrNull(),
): SidebarSectionId[] {
  if (!storage) {
    return [...DEFAULT_SIDEBAR_ORDER];
  }
  try {
    const raw = storage.getItem(DECK_SIDEBAR_ORDER_STORAGE);
    return raw === null
      ? [...DEFAULT_SIDEBAR_ORDER]
      : normalizeSidebarOrder(JSON.parse(raw));
  } catch {
    return [...DEFAULT_SIDEBAR_ORDER];
  }
}

export function saveSidebarOrder(
  order: readonly SidebarSectionId[],
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(
      DECK_SIDEBAR_ORDER_STORAGE,
      JSON.stringify(normalizeSidebarOrder(order)),
    );
  } catch {
    // Storage can be unavailable; the order simply does not persist.
  }
}

/** Moves one section before or after a drop target, leaving the rest ordered. */
export function moveSidebarSection(
  order: readonly SidebarSectionId[],
  from: SidebarSectionId,
  target: SidebarSectionId,
  position: "before" | "after",
): SidebarSectionId[] {
  if (from === target || !order.includes(from) || !order.includes(target)) {
    return [...order];
  }
  const without = order.filter((id) => id !== from);
  const index = without.indexOf(target);
  without.splice(position === "before" ? index : index + 1, 0, from);
  return without;
}

/** Keyboard equivalent: shifts one section up (-1) or down (+1). */
export function shiftSidebarSection(
  order: readonly SidebarSectionId[],
  id: SidebarSectionId,
  delta: -1 | 1,
): SidebarSectionId[] {
  const index = order.indexOf(id);
  const next = index + delta;
  if (index === -1 || next < 0 || next >= order.length) {
    return [...order];
  }
  const moved = [...order];
  moved.splice(index, 1);
  moved.splice(next, 0, id);
  return moved;
}
