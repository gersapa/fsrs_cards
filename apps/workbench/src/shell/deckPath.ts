import type { DeckOut, FsrsCardsClient } from "@fsrs-cards/api-client";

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

/**
 * Segments for a breadcrumb rendering of a deck path.
 *
 * Paths deeper than four levels keep the first three levels for context,
 * then an ellipsis and the current deck:
 * `Country::Estate::County::City::Ward` becomes
 * `["Country", "Estate", "County", "…", "Ward"]`.
 */
export function displayDeckPathSegments(path: string): string[] {
  const parts = path.split("::").filter((part) => part.length > 0);
  if (parts.length <= 4) {
    return parts;
  }
  return [...parts.slice(0, 3), "…", parts[parts.length - 1] ?? ""];
}

/**
 * Render a full path for titles and summaries as a breadcrumb.
 *
 * Short paths use ` > `. Paths deeper than four levels keep the first three
 * levels for context, then an ellipsis and the current deck:
 * `Country/Estate/County/City/Ward` becomes
 * `Country > Estate > County > … > Ward`.
 */
export function displayDeckPath(path: string): string {
  return displayDeckPathSegments(path).join(" > ");
}

/** Display form of a deck's full path; see ``displayDeckPath``. */
export function deckDisplayPath(
  deck: DeckOut,
  byId: Map<string, DeckOut>,
): string {
  return displayDeckPath(deckPathLabel(deck, byId));
}

/**
 * Create each missing segment of a `Parent::Child` path and return the leaf.
 * Existing decks with the same parent and name are reused.
 */
export async function createDeckPath(
  client: Pick<FsrsCardsClient, "createDeck">,
  parts: string[],
  presetId: string,
  existing: DeckOut[],
): Promise<{ deckId: string; decks: DeckOut[] }> {
  let parentId: string | null = null;
  let finalDeckId = "";
  let knownDecks = existing;
  for (const name of parts) {
    let deck = knownDecks.find(
      (candidate) =>
        candidate.parent_id === parentId && candidate.name === name,
    );
    if (!deck) {
      deck = await client.createDeck({
        name,
        preset_id: presetId,
        parent_id: parentId,
        branch_importance: 5,
      });
      knownDecks = [...knownDecks, deck];
    }
    parentId = deck.deck_id;
    finalDeckId = deck.deck_id;
  }
  return { deckId: finalDeckId, decks: knownDecks };
}
