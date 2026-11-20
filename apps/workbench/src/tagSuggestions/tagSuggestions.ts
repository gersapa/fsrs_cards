/**
 * Pure helpers for the editor's suggested-tag chips.
 *
 * The Tags field stays a plain comma-separated string; suggestions are only
 * filtered against it and appended when the user clicks a chip. They are never
 * merged silently, so saving an existing note cannot gain tags by accident.
 */

import { formatTagList, parseTagList } from "../tags/tagList";

export function splitTagText(text: string): string[] {
  return parseTagList(text);
}

export function tagKeys(text: string): Set<string> {
  return new Set(splitTagText(text).map((tag) => tag.toLowerCase()));
}

/** Drop suggestions whose tag is already present in the input. */
export function filterSuggestedTags<T extends { name: string }>(
  suggestions: readonly T[],
  tagsText: string,
): T[] {
  const present = tagKeys(tagsText);
  return suggestions.filter(
    (suggestion) => !present.has(suggestion.name.trim().toLowerCase()),
  );
}

/** Append a chip's tag, preserving case-insensitive uniqueness. */
export function appendSuggestedTag(tagsText: string, name: string): string {
  const tag = name.trim();
  if (!tag) {
    return tagsText;
  }
  const tags = splitTagText(tagsText);
  if (tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) {
    return tagsText;
  }
  return formatTagList([...tags, tag]);
}
