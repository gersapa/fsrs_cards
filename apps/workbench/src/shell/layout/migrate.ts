import {
  DEFAULT_DECK_COLUMNS,
  DEFAULT_SECONDARY_SIDEBAR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  LAYOUT_VERSION,
  layoutSchema,
  type DeckColumns,
  type Layout,
} from "./schema";

export function defaultLayout(): Layout {
  const panel = {
    id: crypto.randomUUID(),
    type: "welcome" as const,
    title: "Welcome",
    config: { kind: "welcome" as const },
  };
  return {
    version: LAYOUT_VERSION,
    panels: [panel],
    activePanelId: panel.id,
    dockview: null,
    shell: {
      activity: "home",
      sidebarOpen: true,
      sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
      secondarySidebarOpen: false,
      secondarySidebarWidth: DEFAULT_SECONDARY_SIDEBAR_WIDTH,
      deckColumns: { ...DEFAULT_DECK_COLUMNS } satisfies DeckColumns,
    },
  };
}

/**
 * Pure layout migration:
 *   v1 → v2 adds the resizable primary sidebar width
 *   v2 → v3 adds the secondary sidebar state and width
 *   v3 → v4 adds the deck column visibility preference
 *   v4 → v5 adds the optional note target to a Notes panel
 *   v5 → v6 adds the Note Types activity and panel type
 * Malformed values and unknown versions/fields fall back to the default layout at the
 * call site.
 */
export function migrateLayout(raw: unknown): Layout | null {
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  let candidate = raw as Record<string, unknown>;

  if (candidate.version === 1) {
    const shell = candidate.shell;
    if (typeof shell !== "object" || shell === null) {
      return null;
    }
    candidate = {
      ...candidate,
      version: 2,
      shell: {
        ...(shell as Record<string, unknown>),
        sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
      },
    };
  }

  if (candidate.version === 2) {
    const shell = candidate.shell;
    if (typeof shell !== "object" || shell === null) {
      return null;
    }
    candidate = {
      ...candidate,
      version: 3,
      shell: {
        ...(shell as Record<string, unknown>),
        secondarySidebarOpen: false,
        secondarySidebarWidth: DEFAULT_SECONDARY_SIDEBAR_WIDTH,
      },
    };
  }

  if (candidate.version === 3) {
    const shell = candidate.shell;
    if (typeof shell !== "object" || shell === null) {
      return null;
    }
    candidate = {
      ...candidate,
      version: 4,
      shell: {
        ...(shell as Record<string, unknown>),
        deckColumns: { ...DEFAULT_DECK_COLUMNS },
      },
    };
  }

  if (candidate.version === 4) {
    candidate = { ...candidate, version: 5 };
  }

  if (candidate.version === 5) {
    candidate = { ...candidate, version: LAYOUT_VERSION };
  }

  const result = layoutSchema.safeParse(candidate);
  return result.success ? result.data : null;
}
