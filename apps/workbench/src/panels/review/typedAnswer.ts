/** Typed-answer comparison used by the Review panel. */

export function normalizeTypedAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Compare a typed answer with the card's back. The comparison is deliberately
 * forgiving about case and whitespace; it never auto-selects a rating.
 */
export function typedAnswerMatches(input: string, expected: string): boolean {
  return normalizeTypedAnswer(input) === normalizeTypedAnswer(expected);
}
