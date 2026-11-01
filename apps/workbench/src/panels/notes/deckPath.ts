import type { DeckOut } from "@fsrs-cards/api-client";

/** Split an absolute deck path such as `USMLE::Step1::Cardiology`. */
export function parseDeckPath(input: string): string[] | null {
  const parts = input.split("::").map((part) => part.trim());
  if (parts.length === 0 || parts.some((part) => part === "")) {
    return null;
  }
  return parts;
}

/** Render a deck's full `Parent::Child::Leaf` path for selectors. */
export function deckPathLabel(
  deck: DeckOut,
  byId: Map<string, DeckOut>,
): string {
  const parts = [deck.name];
  const seen = new Set<string>([deck.deck_id]);
  let parentId = deck.parent_id;
  while (parentId !== null && !seen.has(parentId)) {
    const parent = byId.get(parentId);
    if (!parent) {
      break;
    }
    parts.unshift(parent.name);
    seen.add(parent.deck_id);
    parentId = parent.parent_id;
  }
  return parts.join("::");
}
