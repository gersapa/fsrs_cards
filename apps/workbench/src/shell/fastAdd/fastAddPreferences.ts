const DECK_KEY_PREFIX = "fsrs-cards.fast-add.last-deck.v1.";
const TYPE_KEY_PREFIX = "fsrs-cards.fast-add.last-type.v1.";

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    storage()?.setItem(key, value);
  } catch {
    // A blocked storage must never block capturing a note.
  }
}

export function loadLastFastAddDeck(userId: string): string | null {
  return read(DECK_KEY_PREFIX + userId);
}

export function saveLastFastAddDeck(userId: string, deckId: string): void {
  write(DECK_KEY_PREFIX + userId, deckId);
}

export function loadLastFastAddType(userId: string): string | null {
  return read(TYPE_KEY_PREFIX + userId);
}

export function saveLastFastAddType(
  userId: string,
  noteTypeId: string,
): void {
  write(TYPE_KEY_PREFIX + userId, noteTypeId);
}
