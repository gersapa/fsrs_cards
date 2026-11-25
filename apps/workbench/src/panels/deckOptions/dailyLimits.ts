import type { DeckDailyLimitsOut, DeckOut } from "@fsrs-cards/api-client";

export type LimitScope = "preset" | "deck" | "today";

export interface LimitDraft {
  new_per_day: string;
  reviews_per_day: string;
}

export type ParsedLimit =
  | { ok: true; value: number | null }
  | { ok: false; error: string };

/** Parse a blank-as-null non-negative integer field. */
export function parseOptionalLimit(value: string): ParsedLimit {
  const trimmed = value.trim();
  if (trimmed === "") {
    return { ok: true, value: null };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: "Daily limits must be whole numbers." };
  }
  return { ok: true, value: Number(trimmed) };
}

export function limitText(value: number | null | undefined): string {
  return value === null || value === undefined ? "" : String(value);
}

export function deckDraftFrom(deck: DeckOut): LimitDraft {
  return {
    new_per_day: limitText(deck.new_per_day),
    reviews_per_day: limitText(deck.reviews_per_day),
  };
}

export function todayDraftFrom(out: DeckDailyLimitsOut): LimitDraft {
  return {
    new_per_day: limitText(out.today.new_per_day),
    reviews_per_day: limitText(out.today.reviews_per_day),
  };
}

/** The value a blank today field would inherit (deck override, else preset). */
export function todayInheritedLimit(
  out: DeckDailyLimitsOut | null,
  field: "new" | "reviews",
): number | undefined {
  if (out === null) {
    return undefined;
  }
  const value =
    field === "new" ? out.deck.new_per_day : out.deck.reviews_per_day;
  if (value !== null && value !== undefined) {
    return value;
  }
  return field === "new"
    ? out.preset.new_per_day ?? undefined
    : out.preset.reviews_per_day ?? undefined;
}

/** The value a blank deck field would inherit from the deck's preset. */
export function deckInheritedLimit(
  field: "new" | "reviews",
  preset: { new_per_day: number; reviews_per_day: number } | undefined,
): number | undefined {
  if (preset === undefined) {
    return undefined;
  }
  return field === "new" ? preset.new_per_day : preset.reviews_per_day;
}
