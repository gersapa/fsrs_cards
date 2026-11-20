/**
 * Pure sizing and collapse rules for the Decks sidebar's section stack.
 *
 * Expanded sections share the stack body by their stored fractions. A single
 * expanded section always uses the whole body. The adjacent-pane splitter
 * model adjusts only the two sections it sits between, so the user's 65% and
 * 40% numbers are upper bounds rather than a rigid allocation.
 */

import { normalizeSidebarOrder } from "./sidebarOrder";
import {
  SECTION_DEFINITIONS,
  SIDEBAR_SECTION_ORDER,
  type SidebarSectionId,
  type SidebarStackState,
} from "./sidebarStack";

export interface SectionLayout {
  id: SidebarSectionId;
  expanded: boolean;
  /** flex-grow value; 0 for a collapsed section. */
  grow: number;
}

export interface SplitterPair {
  above: SidebarSectionId;
  below: SidebarSectionId;
}

export function visibleSectionIds(
  state: SidebarStackState,
  hidden: readonly SidebarSectionId[] = [],
  order: readonly SidebarSectionId[] = SIDEBAR_SECTION_ORDER,
): SidebarSectionId[] {
  return normalizeSidebarOrder(order).filter(
    (id) => state[id].enabled && !hidden.includes(id),
  );
}

export function expandedSectionIds(
  state: SidebarStackState,
  hidden: readonly SidebarSectionId[] = [],
  order: readonly SidebarSectionId[] = SIDEBAR_SECTION_ORDER,
): SidebarSectionId[] {
  return visibleSectionIds(state, hidden, order).filter(
    (id) => state[id].expanded,
  );
}

export function minFractionFor(
  id: SidebarSectionId,
  expandedIds: readonly SidebarSectionId[],
): number {
  if (id === "today" && expandedIds.length > 1) {
    // Today keeps a visible body while others share the stack; the bound
    // follows it wherever it was reordered to.
    return 0.2;
  }
  return SECTION_DEFINITIONS[id].minFraction;
}

export function maxFractionFor(
  id: SidebarSectionId,
  expandedIds: readonly SidebarSectionId[],
): number {
  if (expandedIds.length <= 1) {
    return 1;
  }
  if (id === "tags" && expandedIds.includes("decks")) {
    return 0.65;
  }
  if (id === "today" && expandedIds.length > 1) {
    return 0.4;
  }
  return SECTION_DEFINITIONS[id].maxFraction;
}

export function effectiveMaxFraction(
  id: SidebarSectionId,
  expandedIds: readonly SidebarSectionId[],
): number {
  const others = expandedIds.filter((other) => other !== id);
  const reserved = others.reduce(
    (total, other) => total + minFractionFor(other, expandedIds),
    0,
  );
  return Math.max(
    minFractionFor(id, expandedIds),
    Math.min(maxFractionFor(id, expandedIds), 1 - reserved),
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Normalize expanded fractions to sum to one while honoring bounds. */
function normalizedFractions(
  state: SidebarStackState,
  expandedIds: readonly SidebarSectionId[],
): Record<SidebarSectionId, number> {
  const result = {} as Record<SidebarSectionId, number>;
  if (expandedIds.length === 0) {
    return result;
  }
  if (expandedIds.length === 1) {
    const only = expandedIds[0];
    if (only) {
      result[only] = 1;
    }
    return result;
  }
  let fractions = expandedIds.map((id) => state[id].fraction);
  for (let pass = 0; pass < 4; pass += 1) {
    fractions = fractions.map((value, index) => {
      const id = expandedIds[index];
      if (!id) {
        return value;
      }
      return clamp(
        value,
        minFractionFor(id, expandedIds),
        effectiveMaxFraction(id, expandedIds),
      );
    });
    const total = fractions.reduce((sum, value) => sum + value, 0);
    if (total <= 0) {
      fractions = expandedIds.map(() => 1 / expandedIds.length);
    } else {
      fractions = fractions.map((value) => value / total);
    }
  }
  fractions.forEach((value, index) => {
    const id = expandedIds[index];
    if (id) {
      result[id] = value;
    }
  });
  return result;
}

export function computeLayout(
  state: SidebarStackState,
  hidden: readonly SidebarSectionId[] = [],
  order: readonly SidebarSectionId[] = SIDEBAR_SECTION_ORDER,
): SectionLayout[] {
  const visible = visibleSectionIds(state, hidden, order);
  const expanded = expandedSectionIds(state, hidden, order);
  const fractions = normalizedFractions(state, expanded);
  return visible.map((id) => ({
    id,
    expanded: state[id].expanded,
    grow: state[id].expanded ? (fractions[id] ?? 0) : 0,
  }));
}

export function splitterPairs(
  state: SidebarStackState,
  hidden: readonly SidebarSectionId[] = [],
  order: readonly SidebarSectionId[] = SIDEBAR_SECTION_ORDER,
): SplitterPair[] {
  const visible = visibleSectionIds(state, hidden, order);
  const pairs: SplitterPair[] = [];
  for (let index = 0; index < visible.length - 1; index += 1) {
    const above = visible[index];
    const below = visible[index + 1];
    if (!above || !below) {
      continue;
    }
    if (state[above].expanded && state[below].expanded) {
      pairs.push({ above, below });
    }
  }
  return pairs;
}

export function normalizeStateFractions(
  state: SidebarStackState,
  hidden: readonly SidebarSectionId[] = [],
  order: readonly SidebarSectionId[] = SIDEBAR_SECTION_ORDER,
): SidebarStackState {
  const expanded = expandedSectionIds(state, hidden, order);
  const fractions = normalizedFractions(state, expanded);
  const next = { ...state };
  for (const id of SIDEBAR_SECTION_ORDER) {
    if (expanded.includes(id)) {
      next[id] = { ...next[id], fraction: fractions[id] ?? 0 };
    }
  }
  return next;
}

export function toggleSection(
  state: SidebarStackState,
  id: SidebarSectionId,
  hidden: readonly SidebarSectionId[] = [],
  order: readonly SidebarSectionId[] = SIDEBAR_SECTION_ORDER,
): SidebarStackState {
  const visible = visibleSectionIds(state, hidden, order);
  if (!visible.includes(id)) {
    return state;
  }
  const next = { ...state };
  if (state[id].expanded) {
    next[id] = { ...next[id], expanded: false };
  } else {
    next[id] = {
      ...next[id],
      expanded: true,
      fraction: Math.max(
        next[id].fraction,
        SECTION_DEFINITIONS[id].defaultFraction,
      ),
    };
  }
  return normalizeStateFractions(next, hidden, order);
}

/** Collapse every section; the stack becomes a wall of headers by design. */
export function collapseAllSections(
  state: SidebarStackState,
): SidebarStackState {
  const next = { ...state };
  for (const id of SIDEBAR_SECTION_ORDER) {
    next[id] = { ...next[id], expanded: false };
  }
  return next;
}

/** Expand every visible and enabled section. */
export function expandAllSections(
  state: SidebarStackState,
  hidden: readonly SidebarSectionId[] = [],
  order: readonly SidebarSectionId[] = SIDEBAR_SECTION_ORDER,
): SidebarStackState {
  const next = { ...state };
  for (const id of visibleSectionIds(state, hidden, order)) {
    next[id] = {
      ...next[id],
      expanded: true,
      fraction: Math.max(
        next[id].fraction,
        SECTION_DEFINITIONS[id].defaultFraction,
      ),
    };
  }
  return normalizeStateFractions(next, hidden, order);
}

export function resizePair(
  state: SidebarStackState,
  above: SidebarSectionId,
  below: SidebarSectionId,
  delta: number,
  hidden: readonly SidebarSectionId[] = [],
  order: readonly SidebarSectionId[] = SIDEBAR_SECTION_ORDER,
): SidebarStackState {
  if (!state[above].expanded || !state[below].expanded) {
    return state;
  }
  const expanded = expandedSectionIds(state, hidden, order);
  const fractions = normalizedFractions(state, expanded);
  const currentAbove = fractions[above] ?? state[above].fraction;
  const currentBelow = fractions[below] ?? state[below].fraction;
  const minAbove = minFractionFor(above, expanded);
  const maxAbove = effectiveMaxFraction(above, expanded);
  const minBelow = minFractionFor(below, expanded);
  const maxBelow = effectiveMaxFraction(below, expanded);
  const deltaMin = Math.max(minAbove - currentAbove, currentBelow - maxBelow);
  const deltaMax = Math.min(maxAbove - currentAbove, currentBelow - minBelow);
  const applied = Math.max(deltaMin, Math.min(deltaMax, delta));
  if (!Number.isFinite(applied) || applied === 0) {
    return state;
  }
  const next = { ...state };
  // Keep every expanded section on its normalized value before applying the
  // pair delta so the total stays one.
  for (const id of expanded) {
    next[id] = { ...next[id], fraction: fractions[id] ?? next[id].fraction };
  }
  next[above] = { ...next[above], fraction: currentAbove + applied };
  next[below] = { ...next[below], fraction: currentBelow - applied };
  return next;
}
