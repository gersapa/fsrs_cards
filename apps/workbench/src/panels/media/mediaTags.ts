import type { MediaTagSuggestionOut } from "@fsrs-cards/api-client";

import { formatTagList, parseTagList } from "../../tags/tagList";

/** Pure helpers for media tag inputs and chips. */

export const MAX_MEDIA_TAG_LENGTH = 64;
export const MAX_MEDIA_TAGS = 32;

export function parseTagInput(value: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of parseTagList(value)) {
    const tag = part.toLocaleLowerCase();
    if (!tag || seen.has(tag)) {
      continue;
    }
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

export function tagsInputValue(tags: readonly string[]): string {
  return formatTagList(tags);
}

export function tagMatches(tag: string, filter: string): boolean {
  const needle = filter.trim().toLocaleLowerCase();
  return needle === "" || tag.toLocaleLowerCase().includes(needle);
}

export function visibleTags(
  tags: readonly string[],
  limit = 2,
): { shown: string[]; extra: number } {
  return {
    shown: tags.slice(0, limit),
    extra: Math.max(0, tags.length - limit),
  };
}

/** Hide suggestions already present in the comma-separated tag input. */
export function filterMediaTagSuggestions(
  suggestions: readonly MediaTagSuggestionOut[],
  tagsText: string,
): MediaTagSuggestionOut[] {
  const present = new Set(parseTagInput(tagsText));
  return suggestions.filter(
    (suggestion) => !present.has(suggestion.tag.toLocaleLowerCase()),
  );
}

export function mediaSuggestionReasonLabel(
  suggestion: Pick<MediaTagSuggestionOut, "reason" | "support">,
): string {
  switch (suggestion.reason) {
    case "alt":
      return "Matches the image description";
    case "link":
      return "Matches the linked text";
    case "title":
      return "Matches the image name";
    case "note_tag":
      return "Used as a tag on a note using this image";
    case "nearby":
      return "Mentioned near this image";
    case "cooccurrence":
      return suggestion.support > 1
        ? `Used on other images in ${suggestion.support} notes`
        : "Used on another image in the same note";
    case "similar_notes":
      return "Related through similar notes";
  }
}
