import { profileStorage } from "../profileStorage";

const DECK_KEY = "fsrs-cards.fast-add.last-deck.v1";
const TYPE_KEY = "fsrs-cards.fast-add.last-type.v1";

function storage(): Storage | null {
  return profileStorage();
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

export function loadLastFastAddDeck(_userId: string): string | null {
  return read(DECK_KEY);
}

export function saveLastFastAddDeck(_userId: string, deckId: string): void {
  write(DECK_KEY, deckId);
}

export function loadLastFastAddType(_userId: string): string | null {
  return read(TYPE_KEY);
}

export function saveLastFastAddType(
  _userId: string,
  noteTypeId: string,
): void {
  write(TYPE_KEY, noteTypeId);
}
