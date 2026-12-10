/**
 * Card-flag values shared by Review, the Notes editor, and the Browser editor.
 *
 * Flags are app-owned and per card: 0 means no flag, 1-6 are the selectable
 * colors, and legacy libraries may still hold 7. The last color the user chose
 * is a per-profile convenience used by the single-click toggle.
 */

import { profileStorage } from "./profileStorage";

export const FLAG_LAST_USED_KEY = "fsrs-cards.flags.last.v1";
export const DEFAULT_FLAG_COLOR = 1;

export interface FlagOption {
  value: 1 | 2 | 3 | 4 | 5 | 6;
  name: string;
}

export const FLAG_OPTIONS: readonly FlagOption[] = [
  { value: 1, name: "Red" },
  { value: 2, name: "Orange" },
  { value: 3, name: "Green" },
  { value: 4, name: "Blue" },
  { value: 5, name: "Yellow" },
  { value: 6, name: "White" },
];

/** Indexed by flag value: 0 is no flag, 1-6 are the palette colors. */
export const FLAG_LABELS: readonly string[] = [
  "No flag",
  ...FLAG_OPTIONS.map((option) => option.name),
];

/** The order F advances through while the palette is open. */
export const FLAG_CYCLE: readonly number[] = [1, 2, 3, 4, 5, 6, 0];

/**
 * The next choice after `current`, wrapping through No flag back to Red.
 * Legacy or unknown values (7, 8, …) start the palette at Red.
 */
export function nextFlagChoice(current: number): number {
  const index = FLAG_CYCLE.indexOf(current);
  return FLAG_CYCLE[(index + 1 + FLAG_CYCLE.length) % FLAG_CYCLE.length] ?? 1;
}

/** A human label for any stored value, including the legacy 7. */
export function flagLabel(value: number): string {
  if (Number.isInteger(value) && value >= 0 && value < FLAG_LABELS.length) {
    return FLAG_LABELS[value] ?? `Flag ${value}`;
  }
  return `Flag ${value}`;
}

/** The CSS color token for a selectable flag, or undefined for 0/legacy 7. */
export function flagColor(value: number): string | undefined {
  if (!Number.isInteger(value) || value < 1 || value > 6) {
    return undefined;
  }
  return `var(--flag-${value})`;
}

/** Whether the value is one of the six selectable palette colors. */
export function isPaletteFlag(value: unknown): value is 1 | 2 | 3 | 4 | 5 | 6 {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 6
  );
}

/** Normalize a stored or user-supplied value to a selectable color. */
export function normalizeLastFlag(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return isPaletteFlag(number) ? number : DEFAULT_FLAG_COLOR;
}

/** The flag a single click writes: clear when flagged, else the last color. */
export function toggleFlag(current: number, lastUsed: number): number {
  return current > 0 ? 0 : normalizeLastFlag(lastUsed);
}

function storageOrNull(): Storage | null {
  return profileStorage();
}

export function readLastFlag(storage: Storage | null = storageOrNull()): number {
  if (!storage) {
    return DEFAULT_FLAG_COLOR;
  }
  try {
    return normalizeLastFlag(storage.getItem(FLAG_LAST_USED_KEY));
  } catch {
    return DEFAULT_FLAG_COLOR;
  }
}

/** Remember a palette choice. Clear (0) and legacy values are never stored. */
export function rememberLastFlag(
  value: number,
  storage: Storage | null = storageOrNull(),
): void {
  if (!storage || !isPaletteFlag(value)) {
    return;
  }
  try {
    storage.setItem(FLAG_LAST_USED_KEY, String(value));
  } catch {
    // Blocked storage must not break the flag control.
  }
}
