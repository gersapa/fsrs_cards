/**
 * Typed-answer comparison shared by Review and Quick Find.
 *
 * The comparison is deliberately forgiving about case and whitespace; it
 * never auto-selects a rating.
 */

export function normalizeTypedAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Reduce the card's Markdown/safe-HTML back to the text a learner would type. */
export function plainCardText(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)([\s\S]*?)\1/g, "$2")
    .replace(/(\*|_)([\s\S]*?)\1/g, "$2")
    .replace(/~~([\s\S]*?)~~/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-+*]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/<[^>]+>/g, "");
}

/**
 * Compare a typed answer with the card's back. The comparison is deliberately
 * forgiving about case and whitespace; it never auto-selects a rating.
 */
export function typedAnswerMatches(input: string, expected: string): boolean {
  return (
    normalizeTypedAnswer(input) === normalizeTypedAnswer(plainCardText(expected))
  );
}

function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");
}

/**
 * Compare one `{{type:Field}}` segment. Unlike the legacy whole-answer toggle,
 * the comparison is case-sensitive unless the token carries `ci`.
 */
export function typedSegmentMatches(
  input: string,
  expected: string,
  modifiers: readonly string[],
): boolean {
  let actual = plainCardText(input);
  let wanted = plainCardText(expected);
  if (modifiers.includes("nc")) {
    actual = stripDiacritics(actual);
    wanted = stripDiacritics(wanted);
  }
  if (modifiers.includes("ci")) {
    actual = actual.toLowerCase();
    wanted = wanted.toLowerCase();
  }
  return (
    actual.trim().replace(/\s+/g, " ") === wanted.trim().replace(/\s+/g, " ")
  );
}
