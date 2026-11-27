import {
  adHocQueryScope,
  type AdHocReviewScope,
} from "../../shell/adHocReview";
import { rsdToScope } from "../../shell/rsd";
import { deckSearch, tagSearch } from "../../shell/searchSyntax";
import type { TodaySearch } from "../../shell/todaySearches";
import type { SavedSearch } from "./savedSearches";
import {
  flagFacetValue,
  noteTypeFacetValue,
  stateFacetValue,
  todayFacetValue,
  untaggedFacetValue,
} from "./sidebarSelection";

export interface TreeReviewTarget {
  key: string;
  label: string;
  scope: AdHocReviewScope;
  disabled: boolean;
  title?: string;
}

const SUSPENDED_QUERIES = new Set(["is:suspended", "is:buried"]);

function deckScope(
  path: string,
  deckId: string | undefined,
  subtreeIds: readonly string[],
): AdHocReviewScope {
  if (deckId !== undefined) {
    return {
      deck_ids: [deckId],
      include_subdecks: true,
      tag: null,
      group_id: null,
      card_ids: [],
      include_new: true,
      query: null,
      rsd: null,
    };
  }
  if (subtreeIds.length > 0) {
    return {
      deck_ids: [...subtreeIds],
      include_subdecks: true,
      tag: null,
      group_id: null,
      card_ids: [],
      include_new: true,
      query: null,
      rsd: null,
    };
  }
  return adHocQueryScope(deckSearch(path));
}

export function deckReviewTarget(input: {
  path: string;
  deckId?: string;
  subtreeIds: readonly string[];
  count?: number;
  busy: boolean;
}): TreeReviewTarget {
  return {
    key: `decks:${input.path}`,
    label: `Deck: ${input.path}`,
    scope: deckScope(input.path, input.deckId, input.subtreeIds),
    disabled: input.busy || input.count === 0,
  };
}

export function tagReviewTarget(input: {
  path: string;
  total?: number;
  busy: boolean;
}): TreeReviewTarget {
  return {
    key: `tags:${input.path}`,
    label: `Tag: ${input.path}`,
    scope: adHocQueryScope(tagSearch(input.path)),
    disabled: input.busy || input.total === 0,
  };
}

export function untaggedReviewTarget(busy: boolean): TreeReviewTarget {
  return {
    key: "tags:untagged",
    label: "Untagged",
    scope: adHocQueryScope(untaggedFacetValue().include),
    disabled: busy,
  };
}

export function todayReviewTarget(
  entry: TodaySearch,
  count: number | undefined,
  busy: boolean,
): TreeReviewTarget {
  return {
    key: `today:${entry.countKey}`,
    label: `Today: ${entry.label}`,
    scope: adHocQueryScope(todayFacetValue(entry).include),
    disabled: busy || count === 0,
  };
}

export function flagReviewTarget(
  flag: number,
  label: string,
  count: number | undefined,
  busy: boolean,
): TreeReviewTarget {
  return {
    key: `flags:${flag}`,
    label: `Flag: ${label}`,
    scope: adHocQueryScope(flagFacetValue(flag).include),
    disabled: busy || count === 0,
  };
}

export function stateReviewTarget(
  entry: { label: string; query: string; countKey: string },
  count: number | undefined,
  busy: boolean,
): TreeReviewTarget {
  const skipped = SUSPENDED_QUERIES.has(entry.query);
  return {
    key: `state:${entry.countKey}`,
    label: `State: ${entry.label}`,
    scope: adHocQueryScope(stateFacetValue(entry.query).include),
    disabled: busy || count === 0 || skipped,
    title: skipped
      ? "The review queue skips suspended and buried cards."
      : undefined,
  };
}

export function noteTypeReviewTarget(
  name: string,
  count: number | undefined,
  busy: boolean,
): TreeReviewTarget {
  return {
    key: `noteTypes:${name}`,
    label: `Note type: ${name}`,
    scope: adHocQueryScope(noteTypeFacetValue(name).include),
    disabled: busy || count === 0,
  };
}

export function savedSearchReviewTarget(
  search: SavedSearch,
  busy: boolean,
): TreeReviewTarget {
  const emptyGrammar = search.query.trim() === "";
  return {
    key: `saved:${search.name}`,
    label: `Saved search: ${search.name}`,
    scope: adHocQueryScope(
      search.query,
      search.rsd ? rsdToScope(search.rsd) : null,
    ),
    disabled: busy || emptyGrammar,
    title: emptyGrammar
      ? "This saved search has no grammar; reviewing it would mean every card."
      : undefined,
  };
}
