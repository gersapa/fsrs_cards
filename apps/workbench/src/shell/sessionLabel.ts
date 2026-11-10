import type { SessionSummaryOut } from "@fsrs-cards/api-client";

export type DeckLabelLookup = (deckId: string) => string | null;

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function cardCount(count: number): string {
  return `${count} card${count === 1 ? "" : "s"}`;
}

function sessionKind(mode: string): string {
  return mode === "normal" ? "set" : `${mode} set`;
}

/**
 * A short description of a set's scope. The session payload stores deck ids
 * only, so deck names come from the caller when they are available.
 */
export function describeSessionScope(
  scope: Record<string, unknown>,
  deckLabel?: DeckLabelLookup,
): string {
  const query = nonEmptyString(scope.query);
  if (query) {
    return query.startsWith("tag:") ? query : `Search: ${query}`;
  }
  const tag = nonEmptyString(scope.tag);
  if (tag) {
    return `Tag: ${tag}`;
  }
  if (nonEmptyString(scope.group_id)) {
    return "Saved group";
  }
  const cardIds = stringList(scope.card_ids);
  if (cardIds.length > 0) {
    return `${cardCount(cardIds.length)} selected`;
  }
  const deckIds = stringList(scope.deck_ids);
  if (deckIds.length === 1) {
    const label = deckLabel?.(deckIds[0]!);
    return label ? `Deck: ${label}` : "Deck set";
  }
  if (deckIds.length > 1) {
    return `${deckIds.length} decks`;
  }
  return "All due cards";
}

/** True when a set's scope names decks, so labels need deck display paths. */
export function sessionHasDeckScope(scope: Record<string, unknown>): boolean {
  return stringList(scope.deck_ids).length > 0;
}

/** The set's kind and scope, for example `filtered set (tag:biology)`. */
export function describeSession(
  session: SessionSummaryOut,
  deckLabel?: DeckLabelLookup,
): string {
  return `${sessionKind(session.mode)} (${describeSessionScope(
    session.scope,
    deckLabel,
  )})`;
}
