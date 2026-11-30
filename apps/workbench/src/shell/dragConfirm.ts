/**
 * When a Browse drag drop asks for confirmation before applying.
 *
 * These are per-profile UI conveniences like saved searches and the visible
 * columns. They hold no card content and never reach the backend. The Browse
 * panel reads them at drop time, so a Settings change applies immediately.
 */

export interface DragConfirmSettings {
  /** Ask before moving cards to another deck. */
  deck: boolean;
  /** Ask before adding a tag to the affected notes. */
  tags: boolean;
  /** Ask before changing flags. */
  flags: boolean;
  /** Only ask when the drop affects at least this many cards. */
  minCards: number;
}

export type DragConfirmKind = "deck" | "tags" | "flags";

export const DEFAULT_DRAG_CONFIRM: DragConfirmSettings = {
  deck: true,
  tags: false,
  flags: false,
  minCards: 50,
};

export const MIN_DRAG_CONFIRM_CARDS = 1;
export const MAX_DRAG_CONFIRM_CARDS = 2000;

const STORAGE_KEY = "fsrs-cards.drag-confirm.v1";

function storageOrNull(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function clampMinCards(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_DRAG_CONFIRM.minCards;
  }
  const rounded = Math.round(value);
  return Math.min(
    MAX_DRAG_CONFIRM_CARDS,
    Math.max(MIN_DRAG_CONFIRM_CARDS, rounded),
  );
}

/** Repairs partial or malformed stored data; unknown keys are ignored. */
export function normalizeDragConfirmSettings(
  value: unknown,
): DragConfirmSettings {
  if (typeof value !== "object" || value === null) {
    return { ...DEFAULT_DRAG_CONFIRM };
  }
  const record = value as Record<string, unknown>;
  return {
    deck:
      typeof record.deck === "boolean"
        ? record.deck
        : DEFAULT_DRAG_CONFIRM.deck,
    tags:
      typeof record.tags === "boolean"
        ? record.tags
        : DEFAULT_DRAG_CONFIRM.tags,
    flags:
      typeof record.flags === "boolean"
        ? record.flags
        : DEFAULT_DRAG_CONFIRM.flags,
    minCards: clampMinCards(record.minCards),
  };
}

export function loadDragConfirmSettings(
  storage = storageOrNull(),
): DragConfirmSettings {
  if (!storage) {
    return { ...DEFAULT_DRAG_CONFIRM };
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw === null
      ? { ...DEFAULT_DRAG_CONFIRM }
      : normalizeDragConfirmSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_DRAG_CONFIRM };
  }
}

export function saveDragConfirmSettings(
  settings: DragConfirmSettings,
  storage = storageOrNull(),
): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify(normalizeDragConfirmSettings(settings)),
    );
  } catch {
    // Storage can be unavailable; the choice then lasts this session.
  }
}

/** The enabled kind plus the shared minimum-size threshold decide the dialog. */
export function shouldConfirmDrag(
  kind: DragConfirmKind,
  cardCount: number,
  settings: DragConfirmSettings,
): boolean {
  return (
    settings[kind] &&
    cardCount > 0 &&
    cardCount >= clampMinCards(settings.minCards)
  );
}
