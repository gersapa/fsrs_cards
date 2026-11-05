const KEY_PREFIX = "fsrs-cards.fast-add.last-deck.v1.";

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadLastFastAddDeck(userId: string): string | null {
  try {
    return storage()?.getItem(KEY_PREFIX + userId) ?? null;
  } catch {
    return null;
  }
}

export function saveLastFastAddDeck(userId: string, deckId: string): void {
  try {
    storage()?.setItem(KEY_PREFIX + userId, deckId);
  } catch {
    // A blocked storage must never block capturing a note.
  }
}
