import {
  DEFAULT_DECK_COLUMNS,
  DEFAULT_SECONDARY_SIDEBAR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  LAYOUT_VERSION,
  layoutSchema,
  MIN_SIDEBAR_WIDTH,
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
 *   v6 → v7 replaces tabbed groups with one panel per group: only the active
 *          panel survives and the Dockview tree is rebuilt without tabs
 *   v7 → v8 raises the primary sidebar's minimum width to 350px so the deck
 *          table stays legible (a later refinement lowers the minimum again to
 *          220px (later 160px) and hides count columns for narrow widths, which needs no
 *          migration because stored widths are still valid)
 *   v8 → v9 removes the Library activity; a layout saved on it falls back to
 *          the Home activity (the Note Editor shortcut still opens Notes)
 *   v9 → v10 removes the Planner activity and panel; a layout saved on it falls
 *          back to Home and drops the planner panel and its Dockview tree
 *   v10 → v11 replaces the Exam planner activity/panel with the Revision
 *          Simulator; an old planner panel is converted in place and the
 *          Dockview tree is rebuilt because the panel type changed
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
    candidate = { ...candidate, version: 6 };
  }

  if (candidate.version === 6) {
    const panels = Array.isArray(candidate.panels) ? candidate.panels : [];
    const active = panels.find(
      (panel) =>
        typeof panel === "object" &&
        panel !== null &&
        (panel as { id?: unknown }).id === candidate.activePanelId,
    );
    const kept = active ?? panels[0];
    candidate = {
      ...candidate,
      version: 7,
      panels: kept === undefined ? [] : [kept],
      activePanelId:
        kept !== undefined &&
        typeof kept === "object" &&
        kept !== null &&
        typeof (kept as { id?: unknown }).id === "string"
          ? (kept as { id: string }).id
          : null,
      dockview: null,
    };
  }

  if (candidate.version === 7) {
    const shell = candidate.shell;
    if (typeof shell !== "object" || shell === null) {
      return null;
    }
    const width = (shell as { sidebarWidth?: unknown }).sidebarWidth;
    candidate = {
      ...candidate,
      version: 8,
      shell: {
        ...(shell as Record<string, unknown>),
        sidebarWidth:
          typeof width === "number" && Number.isFinite(width)
            ? Math.max(MIN_SIDEBAR_WIDTH, Math.round(width))
            : DEFAULT_SIDEBAR_WIDTH,
      },
    };
  }

  if (candidate.version === 8) {
    const shell = candidate.shell;
    if (typeof shell !== "object" || shell === null) {
      return null;
    }
    const activity = (shell as { activity?: unknown }).activity;
    candidate = {
      ...candidate,
      version: 9,
      shell: {
        ...(shell as Record<string, unknown>),
        activity: activity === "library" ? "home" : activity,
      },
    };
  }

  if (candidate.version === 9) {
    const shell = candidate.shell;
    if (typeof shell !== "object" || shell === null) {
      return null;
    }
    const panels = Array.isArray(candidate.panels) ? candidate.panels : [];
    const kept = panels.filter(
      (panel) =>
        !(
          typeof panel === "object" &&
          panel !== null &&
          (panel as { type?: unknown }).type === "planner"
        ),
    );
    const removed = kept.length !== panels.length;
    const activity = (shell as { activity?: unknown }).activity;
    const activeId = candidate.activePanelId;
    const activeStillPresent =
      typeof activeId === "string" &&
      kept.some(
        (panel) =>
          typeof panel === "object" &&
          panel !== null &&
          (panel as { id?: unknown }).id === activeId,
      );
    const first = kept.find(
      (panel) =>
        typeof panel === "object" &&
        panel !== null &&
        typeof (panel as { id?: unknown }).id === "string",
    ) as { id: string } | undefined;
    candidate = {
      ...candidate,
      version: 10,
      panels: kept,
      activePanelId:
        removed && !activeStillPresent ? (first?.id ?? null) : activeId,
      dockview: removed ? null : candidate.dockview,
      shell: {
        ...(shell as Record<string, unknown>),
        activity: activity === "planner" ? "home" : activity,
      },
    };
  }

  if (candidate.version === 10) {
    const shell = candidate.shell;
    if (typeof shell !== "object" || shell === null) {
      return null;
    }
    const panels = Array.isArray(candidate.panels) ? candidate.panels : [];
    let changed = false;
    const converted = panels.map((panel) => {
      if (
        typeof panel === "object" &&
        panel !== null &&
        (panel as { type?: unknown }).type === "exam-planner"
      ) {
        changed = true;
        return {
          ...(panel as Record<string, unknown>),
          type: "revision-simulator",
          title: "Revision simulator",
          config: { kind: "revision-simulator" },
        };
      }
      return panel;
    });
    const activity = (shell as { activity?: unknown }).activity;
    const activityChanged = activity === "examPlanner";
    if (activityChanged) {
      changed = true;
    }
    let nextPanels = converted;
    if (nextPanels.length === 0) {
      nextPanels = [
        {
          id: crypto.randomUUID(),
          type: "welcome",
          title: "Welcome",
          config: { kind: "welcome" },
        },
      ];
      changed = true;
    }
    const activeId = candidate.activePanelId;
    const activeStillPresent =
      typeof activeId === "string" &&
      nextPanels.some(
        (panel) =>
          typeof panel === "object" &&
          panel !== null &&
          (panel as { id?: unknown }).id === activeId,
      );
    const first = nextPanels.find(
      (panel) =>
        typeof panel === "object" &&
        panel !== null &&
        typeof (panel as { id?: unknown }).id === "string",
    ) as { id: string } | undefined;
    candidate = {
      ...candidate,
      version: 11,
      panels: nextPanels,
      activePanelId: activeStillPresent ? activeId : (first?.id ?? null),
      dockview: changed ? null : candidate.dockview,
      shell: {
        ...(shell as Record<string, unknown>),
        activity: activityChanged ? "revisionSimulator" : activity,
      },
    };
  }

  if (candidate.version === 11) {
    const shell = candidate.shell;
    if (typeof shell !== "object" || shell === null) {
      return null;
    }
    const activity = (shell as { activity?: unknown }).activity;
    candidate = {
      ...candidate,
      version: 12,
      shell: {
        ...(shell as Record<string, unknown>),
        activity: activity === "revisionSimulator" ? "exam" : activity,
      },
    };
  }

  const result = layoutSchema.safeParse(candidate);
  if (!result.success) {
    return null;
  }
  const layout = result.data;
  return {
    ...layout,
    // The Media pane became the Media Library without a layout-version bump.
    panels: layout.panels.map((panel) =>
      panel.type === "media" && panel.title === "Media"
        ? { ...panel, title: "Media Library" }
        : panel,
    ),
  };
}
