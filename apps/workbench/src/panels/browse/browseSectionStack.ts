/**
 * State for the Browse filter sidebar's single-scroll accordion.
 *
 * The sidebar is one scroll container below the fixed Filter/controls row:
 * section headers are sticky and each section body keeps its natural height.
 * There are no fractions, grow values, size bounds, or splitters here. The
 * primary Decks sidebar keeps its own separate resizable stack.
 *
 * Expanded/collapsed state is profile-local presentation and holds no card
 * content. The storage key and version stay stable; payloads written by the
 * earlier fraction-based build still load, with their fraction ignored.
 */

import { profileStorage } from "../../shell/profileStorage";
import {
  SIDEBAR_SECTION_IDS,
  normalizeSectionOrder,
  type SidebarSectionId,
} from "./sidebarSections";

export const PINNED_BROWSE_SECTION_IDS = ["saved", "today"] as const;

export type PinnedBrowseSectionId = (typeof PINNED_BROWSE_SECTION_IDS)[number];
export type BrowseSectionId = PinnedBrowseSectionId | SidebarSectionId;

const ALL_BROWSE_SECTION_IDS: readonly BrowseSectionId[] = [
  ...PINNED_BROWSE_SECTION_IDS,
  ...SIDEBAR_SECTION_IDS,
];

export const BROWSE_SECTION_STORAGE =
  "fsrs-cards.browse.section-stack.v1";

const DEFAULT_EXPANDED: Record<BrowseSectionId, boolean> = {
  saved: true,
  today: true,
  flags: true,
  state: true,
  decks: true,
  noteTypes: true,
  tags: false,
};

export interface BrowseSectionState {
  expanded: boolean;
}

export type BrowseSectionStackState = Record<BrowseSectionId, BrowseSectionState>;

export interface BrowseSectionEntry {
  id: BrowseSectionId;
  expanded: boolean;
}

const NO_REVEAL: ReadonlySet<BrowseSectionId> = new Set();

export function defaultBrowseSectionStackState(): BrowseSectionStackState {
  const state = {} as BrowseSectionStackState;
  for (const id of ALL_BROWSE_SECTION_IDS) {
    state[id] = { expanded: DEFAULT_EXPANDED[id] };
  }
  return state;
}

/** Pinned sections first, then the user's stored order for the five. */
export function browseSectionOrder(
  sectionOrder: readonly SidebarSectionId[],
): BrowseSectionId[] {
  return [
    ...PINNED_BROWSE_SECTION_IDS,
    ...normalizeSectionOrder([...sectionOrder]),
  ];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function normalizeLoaded(
  parsed: Record<string, unknown>,
): BrowseSectionStackState {
  const defaults = defaultBrowseSectionStackState();
  const sections = isRecord(parsed.sections) ? parsed.sections : {};
  const state = {} as BrowseSectionStackState;
  for (const id of ALL_BROWSE_SECTION_IDS) {
    const value = isRecord(sections[id]) ? sections[id] : {};
    state[id] = {
      expanded:
        typeof value.expanded === "boolean"
          ? value.expanded
          : defaults[id].expanded,
    };
  }
  return state;
}

export function loadBrowseSectionStack(): BrowseSectionStackState {
  try {
    const raw = profileStorage()?.getItem(BROWSE_SECTION_STORAGE);
    if (!raw) {
      return defaultBrowseSectionStackState();
    }
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed)
      ? normalizeLoaded(parsed)
      : defaultBrowseSectionStackState();
  } catch {
    return defaultBrowseSectionStackState();
  }
}

export function saveBrowseSectionStack(
  state: BrowseSectionStackState,
): void {
  try {
    profileStorage()?.setItem(
      BROWSE_SECTION_STORAGE,
      JSON.stringify({ version: 1, sections: state }),
    );
  } catch {
    // Storage can be unavailable; the stack still works for this mount.
  }
}

/**
 * Ordered entries with the effective open state: a section opened by the
 * search reveal is open for layout only and does not change stored state.
 */
export function browseSectionEntries(
  state: BrowseSectionStackState,
  sectionOrder: readonly SidebarSectionId[],
  revealOpen: ReadonlySet<BrowseSectionId> = NO_REVEAL,
): BrowseSectionEntry[] {
  return browseSectionOrder(sectionOrder).map((id) => ({
    id,
    expanded: state[id].expanded || revealOpen.has(id),
  }));
}

export function toggleBrowseSection(
  state: BrowseSectionStackState,
  id: BrowseSectionId,
): BrowseSectionStackState {
  return {
    ...state,
    [id]: { expanded: !state[id].expanded },
  };
}

export function collapseAllBrowseSections(
  state: BrowseSectionStackState,
): BrowseSectionStackState {
  const next = { ...state };
  for (const id of ALL_BROWSE_SECTION_IDS) {
    next[id] = { expanded: false };
  }
  return next;
}

export function expandAllBrowseSections(
  state: BrowseSectionStackState,
): BrowseSectionStackState {
  const next = { ...state };
  for (const id of ALL_BROWSE_SECTION_IDS) {
    next[id] = { expanded: true };
  }
  return next;
}
