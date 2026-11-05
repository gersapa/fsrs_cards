/**
 * Browser search term helpers shared by the Browse panel and the shell's
 * Decks sidebar. They are pure string builders over the Browser grammar.
 */

/** Quote a value so spaces and parentheses stay part of one search term. */
export function quoteValue(value: string): string {
  if (value === "") {
    return '""';
  }
  if (/[\s()"']/.test(value)) {
    return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }
  return value;
}

export function deckSearch(deckPath: string): string {
  return `deck:${quoteValue(deckPath)}`;
}

export function tagSearch(tag: string): string {
  return `tag:${quoteValue(tag)}`;
}

export function noteTypeSearch(name: string): string {
  return `note:${quoteValue(name)}`;
}
