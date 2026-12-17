/**
 * The browse filter sidebar's reorderable sections. Saved Searches and Today
 * stay pinned above them; Flags, Card State, Decks, Note Types, and Tags can be
 * dragged into any order. The order is a browser-profile convenience, like the
 * saved searches and column choice, and holds no card content.
 */
import { profileStorage } from "../../shell/profileStorage";

export const SIDEBAR_SECTION_IDS = [
  "flags",
  "state",
  "decks",
  "noteTypes",
  "tags",
] as const;

export type SidebarSectionId = (typeof SIDEBAR_SECTION_IDS)[number];

export const DEFAULT_SECTION_ORDER: SidebarSectionId[] = [...SIDEBAR_SECTION_IDS];

const ORDER_KEY = "fsrs-cards.browse.section-order.v1";

function storageOrNull(): Storage | null {
  return profileStorage();
}

function isSectionId(value: unknown): value is SidebarSectionId {
  return (
    typeof value === "string" &&
    (SIDEBAR_SECTION_IDS as readonly string[]).includes(value)
  );
}

/**
 * Keeps known ids in their stored order, drops duplicates and unknown ids, and
 * appends any section a newer build added so it can never become unreachable.
 */
export function normalizeSectionOrder(value: unknown): SidebarSectionId[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_SECTION_ORDER];
  }
  const order: SidebarSectionId[] = [];
  for (const candidate of value) {
    if (isSectionId(candidate) && !order.includes(candidate)) {
      order.push(candidate);
    }
  }
  for (const id of SIDEBAR_SECTION_IDS) {
    if (!order.includes(id)) {
      order.push(id);
    }
  }
  return order;
}

export function loadSectionOrder(
  storage = storageOrNull(),
): SidebarSectionId[] {
  if (!storage) {
    return [...DEFAULT_SECTION_ORDER];
  }
  try {
    const raw = storage.getItem(ORDER_KEY);
    return raw === null
      ? [...DEFAULT_SECTION_ORDER]
      : normalizeSectionOrder(JSON.parse(raw));
  } catch {
    return [...DEFAULT_SECTION_ORDER];
  }
}

export function saveSectionOrder(
  order: SidebarSectionId[],
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(ORDER_KEY, JSON.stringify(normalizeSectionOrder(order)));
  } catch {
    // Storage can be unavailable; the order simply does not persist.
  }
}

/** Moves one section before or after a drop target, leaving the rest ordered. */
export function moveSection(
  order: SidebarSectionId[],
  from: SidebarSectionId,
  target: SidebarSectionId,
  position: "before" | "after",
): SidebarSectionId[] {
  if (from === target || !order.includes(from) || !order.includes(target)) {
    return order;
  }
  const without = order.filter((id) => id !== from);
  const index = without.indexOf(target);
  without.splice(position === "before" ? index : index + 1, 0, from);
  return without;
}

/** Keyboard equivalent: shifts one section up (-1) or down (+1). */
export function shiftSection(
  order: SidebarSectionId[],
  id: SidebarSectionId,
  delta: -1 | 1,
): SidebarSectionId[] {
  const index = order.indexOf(id);
  const next = index + delta;
  if (index === -1 || next < 0 || next >= order.length) {
    return order;
  }
  const moved = [...order];
  moved.splice(index, 1);
  moved.splice(next, 0, id);
  return moved;
}
