/**
 * Comma-separated tag text with CSV-style quoting.
 *
 * Mirrors the backend grammar in
 * apps/api/src/fsrs_cards_api/modules/import_export/tag_list.py. A tag that
 * contains a comma, double quote, or line break is written inside double
 * quotes with internal quotes doubled. `::` nesting is literal.
 */

const DELIMITER = ",";
const QUOTE = '"';

export function parseTagList(text: string): string[] {
  const tags: string[] = [];
  let buffer = "";
  let inQuotes = false;
  let atItemStart = true;
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (inQuotes) {
      if (char === QUOTE) {
        if (text[index + 1] === QUOTE) {
          buffer += QUOTE;
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        buffer += char;
      }
      continue;
    }
    if (char === DELIMITER) {
      pushTag(tags, buffer);
      buffer = "";
      atItemStart = true;
      continue;
    }
    if (atItemStart && /\s/.test(char)) {
      continue;
    }
    if (atItemStart && char === QUOTE) {
      inQuotes = true;
      atItemStart = false;
      continue;
    }
    buffer += char;
    atItemStart = false;
  }
  pushTag(tags, buffer);
  return tags;
}

export function formatTagList(tags: readonly string[]): string {
  const parts: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim();
    if (!tag) {
      continue;
    }
    if (needsQuotes(tag)) {
      parts.push(`${QUOTE}${tag.replace(/"/g, '""')}${QUOTE}`);
    } else {
      parts.push(tag);
    }
  }
  return parts.join(", ");
}

/**
 * Tags as the backend stores them (`normalize_note_tags`): trimmed,
 * NFC-normalized, lowercased, deduplicated, and sorted. Comparing canonical
 * lists means a case or order change that the backend would discard does not
 * count as an unsaved edit.
 */
export function canonicalTagList(tags: readonly string[]): string[] {
  const canonical = new Set<string>();
  for (const raw of tags) {
    const tag = raw.trim();
    if (tag) {
      canonical.add(tag.toLowerCase().normalize("NFC"));
    }
  }
  return [...canonical].sort();
}

export function sameTagList(
  left: readonly string[],
  right: readonly string[],
): boolean {
  const a = canonicalTagList(left);
  const b = canonicalTagList(right);
  return a.length === b.length && a.every((tag, index) => tag === b[index]);
}

function pushTag(tags: string[], buffer: string): void {
  const tag = buffer.trim();
  if (tag) {
    tags.push(tag);
  }
}

function needsQuotes(tag: string): boolean {
  return tag.includes(DELIMITER) || tag.includes(QUOTE) || /[\r\n]/.test(tag);
}
