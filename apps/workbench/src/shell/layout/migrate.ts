import {
  DEFAULT_SECONDARY_SIDEBAR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  LAYOUT_VERSION,
  layoutSchema,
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
    },
  };
}

/**
 * Pure layout migration:
 *   v1 → v2 adds the resizable primary sidebar width
 *   v2 → v3 adds the secondary sidebar state and width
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
      version: LAYOUT_VERSION,
      shell: {
        ...(shell as Record<string, unknown>),
        secondarySidebarOpen: false,
        secondarySidebarWidth: DEFAULT_SECONDARY_SIDEBAR_WIDTH,
      },
    };
  }

  const result = layoutSchema.safeParse(candidate);
  return result.success ? result.data : null;
}
