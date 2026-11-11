/**
 * State for the Decks sidebar's resizable section stack.
 *
 * The four sections are fixed for now. Each remembers whether it is enabled,
 * whether it is expanded, and the share of the stack it last used. Pinned and
 * Decks are mandatory and can never be disabled; Tags and Today stay enabled
 * until the section menus grow real actions. The state is profile-local
 * presentation, so it lives in localStorage rather than the layout schema.
 */

import { profileStorage } from "./profileStorage";

export const DECK_SIDEBAR_SECTIONS_STORAGE =
  "fsrs-cards.deck-sidebar.sections.v1";

export type SidebarSectionId = "pinned" | "decks" | "tags" | "today";

export const SIDEBAR_SECTION_ORDER: readonly SidebarSectionId[] = [
  "pinned",
  "decks",
  "tags",
  "today",
];

export interface SectionDefinition {
  title: string;
  mandatory: boolean;
  defaultEnabled: boolean;
  defaultExpanded: boolean;
  defaultFraction: number;
  minFraction: number;
  /** Percent of the stack body, before minimum constraints are applied. */
  maxFraction: number;
}

export const SECTION_DEFINITIONS: Record<
  SidebarSectionId,
  SectionDefinition
> = {
  pinned: {
    title: "Pinned",
    mandatory: true,
    defaultEnabled: true,
    defaultExpanded: false,
    defaultFraction: 0.15,
    minFraction: 0.08,
    maxFraction: 0.4,
  },
  decks: {
    title: "Decks",
    mandatory: true,
    defaultEnabled: true,
    defaultExpanded: true,
    defaultFraction: 0.45,
    minFraction: 0.15,
    maxFraction: 0.85,
  },
  tags: {
    title: "Tags",
    mandatory: false,
    defaultEnabled: true,
    defaultExpanded: false,
    defaultFraction: 0.2,
    minFraction: 0.1,
    maxFraction: 0.65,
  },
  today: {
    title: "Today",
    mandatory: false,
    defaultEnabled: true,
    defaultExpanded: false,
    defaultFraction: 0.2,
    minFraction: 0.2,
    maxFraction: 0.4,
  },
};

export interface SectionState {
  enabled: boolean;
  expanded: boolean;
  /** Share of the stack body when expanded; retained while collapsed. */
  fraction: number;
}

export type SidebarStackState = Record<SidebarSectionId, SectionState>;

export function defaultSidebarStackState(): SidebarStackState {
  const state = {} as SidebarStackState;
  for (const id of SIDEBAR_SECTION_ORDER) {
    const definition = SECTION_DEFINITIONS[id];
    state[id] = {
      enabled: definition.defaultEnabled,
      expanded: definition.defaultExpanded,
      fraction: definition.defaultFraction,
    };
  }
  return state;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function finiteFraction(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback;
}

function normalizeLoaded(state: SidebarStackState): SidebarStackState {
  const next = { ...state };
  for (const id of SIDEBAR_SECTION_ORDER) {
    const definition = SECTION_DEFINITIONS[id];
    next[id] = {
      enabled: definition.mandatory ? true : state[id].enabled,
      expanded: state[id].expanded,
      fraction: state[id].fraction,
    };
  }
  if (!SIDEBAR_SECTION_ORDER.some((id) => next[id].enabled && next[id].expanded)) {
    next.decks = { ...next.decks, expanded: true };
  }
  return next;
}

export function loadSidebarStackState(): SidebarStackState {
  try {
    const raw = profileStorage()?.getItem(DECK_SIDEBAR_SECTIONS_STORAGE);
    if (!raw) {
      return defaultSidebarStackState();
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return defaultSidebarStackState();
    }
    const defaults = defaultSidebarStackState();
    const sections = isRecord(parsed.sections) ? parsed.sections : {};
    const state = {} as SidebarStackState;
    for (const id of SIDEBAR_SECTION_ORDER) {
      const definition = SECTION_DEFINITIONS[id];
      const value = isRecord(sections[id]) ? sections[id] : {};
      state[id] = {
        enabled:
          typeof value.enabled === "boolean"
            ? value.enabled
            : defaultEnabledFor(definition),
        expanded:
          typeof value.expanded === "boolean"
            ? value.expanded
            : defaults[id].expanded,
        fraction: finiteFraction(value.fraction, defaults[id].fraction),
      };
    }
    return normalizeLoaded(state);
  } catch {
    return defaultSidebarStackState();
  }
}

function defaultEnabledFor(definition: SectionDefinition): boolean {
  return definition.mandatory || definition.defaultEnabled;
}

export function saveSidebarStackState(state: SidebarStackState): void {
  try {
    profileStorage()?.setItem(
      DECK_SIDEBAR_SECTIONS_STORAGE,
      JSON.stringify({ version: 1, sections: state }),
    );
  } catch {
    // Storage can be unavailable; the stack still works for this mount.
  }
}
