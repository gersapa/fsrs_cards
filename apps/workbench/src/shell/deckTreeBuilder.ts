import type { DeckOut } from "@fsrs-cards/api-client";

export interface DeckTreeNode {
  deck: DeckOut;
  children: DeckTreeNode[];
}

/**
 * Build the deck/subdeck tree from the flat deck list. Decks whose parent is
 * missing are shown at the top level; the backend prevents cyclic parents.
 */
export function buildDeckTree(decks: DeckOut[]): DeckTreeNode[] {
  const nodes = new Map<string, DeckTreeNode>();
  for (const deck of decks) {
    nodes.set(deck.deck_id, { deck, children: [] });
  }

  const roots: DeckTreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.deck.parent_id
      ? nodes.get(node.deck.parent_id)
      : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sort = (list: DeckTreeNode[]) => {
    list.sort(
      (left, right) =>
        left.deck.position - right.deck.position ||
        left.deck.name.localeCompare(right.deck.name),
    );
  };
  sort(roots);
  for (const node of nodes.values()) {
    sort(node.children);
  }
  return roots;
}

/** True when `candidateId` is `deckId` or a descendant of it. */
export function isDeckInSubtree(
  deckId: string,
  candidateId: string,
  byId: Map<string, DeckOut>,
): boolean {
  const seen = new Set<string>();
  let current: string | null = candidateId;
  while (current !== null && !seen.has(current)) {
    if (current === deckId) {
      return true;
    }
    seen.add(current);
    current = byId.get(current)?.parent_id ?? null;
  }
  return false;
}

/** Whether `deck` may be placed under `targetParentId` (null = top level). */
export function canPlaceDeck(
  deck: DeckOut,
  targetParentId: string | null,
  byId: Map<string, DeckOut>,
): boolean {
  if (targetParentId === null) {
    return true;
  }
  return !isDeckInSubtree(deck.deck_id, targetParentId, byId);
}

/** Whether `deck` may be moved under `targetParentId` (null = top level). */
export function canMoveDeck(
  deck: DeckOut,
  targetParentId: string | null,
  byId: Map<string, DeckOut>,
): boolean {
  if (deck.parent_id === targetParentId) {
    return false;
  }
  if (targetParentId === null) {
    return true;
  }
  return !isDeckInSubtree(deck.deck_id, targetParentId, byId);
}

export interface DeckCount {
  new: number;
  learn: number;
  due: number;
  total: number;
  mature: number;
  young: number;
}

const ZERO_DECK_COUNT: DeckCount = {
  new: 0,
  learn: 0,
  due: 0,
  total: 0,
  mature: 0,
  young: 0,
};

/** Sum own counts into every ancestor (Anki-style deck roll-up). */
export function rollUpDeckCounts(
  nodes: DeckTreeNode[],
  own: Map<string, DeckCount>,
): Map<string, DeckCount> {
  const result = new Map<string, DeckCount>();
  const visit = (node: DeckTreeNode): DeckCount => {
    const base = own.get(node.deck.deck_id) ?? ZERO_DECK_COUNT;
    const totals = { ...base };
    for (const child of node.children) {
      const childTotals = visit(child);
      totals.new += childTotals.new;
      totals.learn += childTotals.learn;
      totals.due += childTotals.due;
      totals.total += childTotals.total;
      totals.mature += childTotals.mature;
      totals.young += childTotals.young;
    }
    result.set(node.deck.deck_id, totals);
    return totals;
  };
  nodes.forEach(visit);
  return result;
}

/**
 * Collection totals for the virtual All decks row. Each root's entry already
 * includes its descendants, so summing only the roots avoids double-counting.
 */
export function sumRootCounts(
  nodes: readonly DeckTreeNode[],
  rolledUpCounts: ReadonlyMap<string, DeckCount>,
): DeckCount {
  const totals = { ...ZERO_DECK_COUNT };
  for (const node of nodes) {
    const count = rolledUpCounts.get(node.deck.deck_id);
    if (!count) {
      continue;
    }
    totals.new += count.new;
    totals.learn += count.learn;
    totals.due += count.due;
    totals.total += count.total;
    totals.mature += count.mature;
    totals.young += count.young;
  }
  return totals;
}
