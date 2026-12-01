import { describe, expect, it } from "vitest";

import { defaultLayout, migrateLayout } from "../src/shell/layout/migrate";
import {
  clampSidebarWidth,
  DEFAULT_DECK_COLUMNS,
  DEFAULT_SECONDARY_SIDEBAR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  LAYOUT_VERSION,
  MAX_SIDEBAR_WIDTH,
  MIN_SECONDARY_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
} from "../src/shell/layout/schema";

describe("layout persistence", () => {
  it("accepts the default layout", () => {
    const layout = defaultLayout();
    expect(migrateLayout(layout)).toEqual(layout);
    expect(layout.version).toBe(LAYOUT_VERSION);
    expect(layout.panels).toHaveLength(1);
    expect(layout.panels[0]?.type).toBe("welcome");
    expect(layout.activePanelId).toBe(layout.panels[0]?.id);
    expect(layout.shell.activity).toBe("home");
    expect(layout.shell.sidebarOpen).toBe(true);
    expect(layout.shell.sidebarWidth).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(layout.shell.secondarySidebarOpen).toBe(false);
    expect(layout.shell.secondarySidebarWidth).toBe(
      DEFAULT_SECONDARY_SIDEBAR_WIDTH,
    );
    expect(layout.shell.deckColumns).toEqual(DEFAULT_DECK_COLUMNS);
  });

  it("migrates a version 1 layout to the current shape", () => {
    const current = defaultLayout();
    const legacy = {
      ...current,
      version: 1,
      shell: { activity: "home" as const, sidebarOpen: true },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.shell.sidebarWidth).toBe(DEFAULT_SIDEBAR_WIDTH);
    expect(migrated?.shell.secondarySidebarOpen).toBe(false);
    expect(migrated?.shell.secondarySidebarWidth).toBe(
      DEFAULT_SECONDARY_SIDEBAR_WIDTH,
    );
    expect(migrated?.shell.deckColumns).toEqual(DEFAULT_DECK_COLUMNS);
  });

  it("migrates a version 2 layout and preserves its primary width", () => {
    const current = defaultLayout();
    const legacy = {
      ...current,
      version: 2,
      shell: {
        activity: "home" as const,
        sidebarOpen: true,
        sidebarWidth: 360,
      },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.shell.sidebarWidth).toBe(360);
    expect(migrated?.shell.secondarySidebarOpen).toBe(false);
    expect(migrated?.shell.secondarySidebarWidth).toBe(
      DEFAULT_SECONDARY_SIDEBAR_WIDTH,
    );
    expect(migrated?.shell.deckColumns).toEqual(DEFAULT_DECK_COLUMNS);
  });

  it("migrates a version 3 layout and preserves its sidebar widths", () => {
    const current = defaultLayout();
    const legacy = {
      ...current,
      version: 3,
      shell: {
        activity: "home" as const,
        sidebarOpen: true,
        sidebarWidth: 360,
        secondarySidebarOpen: true,
        secondarySidebarWidth: 340,
      },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.shell.sidebarWidth).toBe(360);
    expect(migrated?.shell.secondarySidebarOpen).toBe(true);
    expect(migrated?.shell.secondarySidebarWidth).toBe(340);
    expect(migrated?.shell.deckColumns).toEqual(DEFAULT_DECK_COLUMNS);
  });

  it("migrates a version 4 layout without changing its panels", () => {
    const current = defaultLayout();
    const notesPanel = {
      id: "notes-1",
      type: "notes" as const,
      title: "Notes",
      config: { kind: "notes" as const, deckId: null },
    };
    const legacy = {
      ...current,
      version: 4,
      panels: [notesPanel],
      activePanelId: notesPanel.id,
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.panels).toEqual([notesPanel]);
  });

  it("accepts a Notes panel with a note target", () => {
    const layout = defaultLayout();
    const noteId = "11111111-1111-4111-8111-111111111111";
    const notesPanel = {
      id: "notes-1",
      type: "notes" as const,
      title: "Notes",
      config: { kind: "notes" as const, noteId },
    };
    const migrated = migrateLayout({
      ...layout,
      panels: [notesPanel],
      activePanelId: notesPanel.id,
    });
    expect(migrated?.panels[0]?.config).toEqual({ kind: "notes", noteId });
  });

  it("rejects malformed deck columns", () => {
    const layout = defaultLayout();
    expect(
      migrateLayout({
        ...layout,
        shell: { ...layout.shell, deckColumns: { new: true } },
      }),
    ).toBeNull();
  });

  it("rejects invalid primary and secondary sidebar widths", () => {
    const layout = defaultLayout();
    for (const [field, minimum] of [
      ["sidebarWidth", MIN_SIDEBAR_WIDTH],
      ["secondarySidebarWidth", MIN_SECONDARY_SIDEBAR_WIDTH],
    ] as const) {
      for (const width of [minimum - 1, MAX_SIDEBAR_WIDTH + 1, 260.5]) {
        expect(
          migrateLayout({
            ...layout,
            shell: { ...layout.shell, [field]: width },
          }),
        ).toBeNull();
      }
    }
  });

  it("raises a version 7 layout's primary width to the new minimum", () => {
    const current = defaultLayout();
    const legacy = {
      ...current,
      version: 7,
      shell: { ...current.shell, sidebarWidth: MIN_SIDEBAR_WIDTH - 30 },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.shell.sidebarWidth).toBe(MIN_SIDEBAR_WIDTH);
    expect(migrated?.panels).toEqual(current.panels);
  });

  it("accepts a narrow width at the lowered minimum", () => {
    const layout = defaultLayout();
    const migrated = migrateLayout({
      ...layout,
      shell: { ...layout.shell, sidebarWidth: MIN_SIDEBAR_WIDTH },
    });

    expect(migrated?.shell.sidebarWidth).toBe(MIN_SIDEBAR_WIDTH);
    expect(MIN_SIDEBAR_WIDTH).toBeLessThan(DEFAULT_SIDEBAR_WIDTH);
  });

  it("clamps sidebar widths for drag and keyboard resizing", () => {
    expect(clampSidebarWidth(MIN_SIDEBAR_WIDTH - 50)).toBe(MIN_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(400)).toBe(400);
    expect(clampSidebarWidth(MAX_SIDEBAR_WIDTH + 50)).toBe(MAX_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(Number.NaN)).toBe(DEFAULT_SIDEBAR_WIDTH);
  });

  it("rejects an unknown layout version", () => {
    const layout = { ...defaultLayout(), version: 99 };
    expect(migrateLayout(layout)).toBeNull();
  });

  it("rejects unknown panel types", () => {
    const layout = defaultLayout();
    const invalid = {
      ...layout,
      panels: [{ ...layout.panels[0], type: "mystery" }],
    };
    expect(migrateLayout(invalid)).toBeNull();
  });

  it("rejects stray document content in the layout", () => {
    const layout = { ...defaultLayout(), noteBody: "secret" };
    expect(migrateLayout(layout)).toBeNull();
  });

  it("rejects an empty panel list", () => {
    const layout = { ...defaultLayout(), panels: [], activePanelId: null };
    expect(migrateLayout(layout)).toBeNull();
  });

  it("accepts a notes panel and a decks activity", () => {
    const layout = defaultLayout();
    const notes = {
      id: "notes-1",
      type: "notes" as const,
      title: "Notes",
      config: { kind: "notes" as const, deckId: null },
    };
    const candidate = {
      ...layout,
      panels: [...layout.panels, notes],
      shell: { ...layout.shell, activity: "decks" as const },
    };
    expect(migrateLayout(candidate)?.panels).toHaveLength(2);
  });

  it("moves a version 8 layout off the removed Library activity", () => {
    const layout = defaultLayout();
    const legacy = {
      ...layout,
      version: 8,
      shell: { ...layout.shell, activity: "library" },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.shell.activity).toBe("home");
  });

  it("migrates a version 9 layout off the removed Planner activity and panel", () => {
    const layout = defaultLayout();
    const planner = {
      id: "planner-1",
      type: "planner",
      title: "Planner",
      config: { kind: "planner" },
    };
    const legacy = {
      ...layout,
      version: 9,
      panels: [...layout.panels, planner],
      activePanelId: "planner-1",
      dockview: { grid: {}, panels: {} },
      shell: { ...layout.shell, activity: "planner" },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.panels).toHaveLength(1);
    expect(migrated?.panels[0]?.type).toBe("welcome");
    expect(migrated?.shell.activity).toBe("home");
    expect(migrated?.activePanelId).toBe(layout.panels[0]?.id);
    expect(migrated?.dockview).toBeNull();
  });

  it("migrates a version 10 Exam planner panel to the Revision simulator", () => {
    const layout = defaultLayout();
    const planner = {
      id: "exam-planner-1",
      type: "exam-planner",
      title: "Exam planner",
      config: { kind: "exam-planner" },
    };
    const notes = {
      id: "notes-1",
      type: "notes",
      title: "Notes",
      config: { kind: "notes" },
    };
    const legacy = {
      ...layout,
      version: 10,
      panels: [planner, notes],
      activePanelId: "exam-planner-1",
      dockview: { grid: {}, panels: {} },
      shell: { ...layout.shell, activity: "examPlanner" },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.panels).toHaveLength(2);
    expect(migrated?.panels[0]?.type).toBe("revision-simulator");
    expect(migrated?.panels[0]?.title).toBe("Revision simulator");
    expect(migrated?.panels[1]?.type).toBe("notes");
    expect(migrated?.shell.activity).toBe("exam");
    expect(migrated?.activePanelId).toBe("exam-planner-1");
    expect(migrated?.dockview).toBeNull();
  });

  it("migrates a version 9 layout through both the planner and simulator steps", () => {
    const layout = defaultLayout();
    const examPlanner = {
      id: "exam-planner-1",
      type: "exam-planner",
      title: "Exam planner",
      config: { kind: "exam-planner" },
    };
    const legacy = {
      ...layout,
      version: 9,
      panels: [examPlanner],
      activePanelId: "exam-planner-1",
      dockview: { grid: {}, panels: {} },
      shell: { ...layout.shell, activity: "examPlanner" },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.panels[0]?.type).toBe("revision-simulator");
    expect(migrated?.shell.activity).toBe("exam");
    expect(migrated?.activePanelId).toBe("exam-planner-1");
  });

  it("renames the revisionSimulator activity to exam without touching the dockview", () => {
    const layout = defaultLayout();
    const simulator = {
      id: "revision-simulator-1",
      type: "revision-simulator",
      title: "Revision simulator",
      config: { kind: "revision-simulator" },
    };
    const notes = {
      id: "notes-1",
      type: "notes",
      title: "Notes",
      config: { kind: "notes" },
    };
    const dockview = { grid: {}, panels: {} };
    const legacy = {
      ...layout,
      version: 11,
      panels: [simulator, notes],
      activePanelId: "revision-simulator-1",
      dockview,
      shell: { ...layout.shell, activity: "revisionSimulator" },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.shell.activity).toBe("exam");
    expect(migrated?.panels.map((panel) => panel.type)).toEqual([
      "revision-simulator",
      "notes",
    ]);
    expect(migrated?.activePanelId).toBe("revision-simulator-1");
    expect(migrated?.dockview).toEqual(dockview);
  });

  it("accepts the revision-scheduler panel", () => {
    const layout = defaultLayout();
    const scheduler = {
      id: "revision-scheduler-1",
      type: "revision-scheduler" as const,
      title: "Revision scheduler",
      config: { kind: "revision-scheduler" as const },
    };

    const migrated = migrateLayout({
      ...layout,
      panels: [scheduler],
      activePanelId: scheduler.id,
      dockview: null,
    });

    expect(migrated?.panels[0]?.type).toBe("revision-scheduler");
  });

  it("migrates a version 6 layout to one tab-free panel", () => {
    const layout = defaultLayout();
    const first = layout.panels[0];
    const hidden = {
      id: "hidden-panel",
      type: "notes" as const,
      title: "Notes",
      config: { kind: "notes" as const },
    };
    const legacy = {
      ...layout,
      version: 6,
      panels: [first, hidden],
      activePanelId: hidden.id,
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.panels).toEqual([hidden]);
    expect(migrated?.activePanelId).toBe(hidden.id);
    expect(migrated?.dockview).toBeNull();
  });

  it("accepts a browse panel and the browse activity", () => {
    const layout = defaultLayout();
    const browse = {
      id: "browse-1",
      type: "browse" as const,
      title: "Browse",
      config: { kind: "browse" as const },
    };
    const candidate = {
      ...layout,
      panels: [...layout.panels, browse],
      shell: { ...layout.shell, activity: "browse" as const },
    };
    const migrated = migrateLayout(candidate);
    expect(migrated?.panels).toHaveLength(2);
    expect(migrated?.shell.activity).toBe("browse");
  });

  it("accepts a quick-search panel", () => {
    const layout = defaultLayout();
    const quickSearch = {
      id: "quick-search-1",
      type: "quick-search" as const,
      title: "Quick Search",
      config: { kind: "quick-search" as const },
    };
    const migrated = migrateLayout({
      ...layout,
      panels: [...layout.panels, quickSearch],
    });
    expect(migrated?.panels).toHaveLength(2);
    expect(migrated?.panels[1]?.type).toBe("quick-search");
  });

  it("rejects note content stored in a panel config", () => {
    const layout = defaultLayout();
    const invalid = {
      ...layout,
      panels: [
        {
          ...layout.panels[0],
          type: "notes",
          config: { kind: "notes", fields: { front: "secret" } },
        },
      ],
    };
    expect(migrateLayout(invalid)).toBeNull();
  });

  it("renames a saved Media panel to Media Library", () => {
    const layout = defaultLayout();
    const migrated = migrateLayout({
      ...layout,
      panels: [
        {
          id: "media-1",
          type: "media",
          title: "Media",
          config: { kind: "media" },
        },
      ],
      activePanelId: "media-1",
    });
    expect(migrated?.panels[0]?.title).toBe("Media Library");

    const notes = migrateLayout({
      ...layout,
      panels: [
        {
          id: "notes-1",
          type: "notes",
          title: "Notes",
          config: { kind: "notes" },
        },
      ],
      activePanelId: "notes-1",
    });
    expect(notes?.panels[0]?.title).toBe("Notes");
  });
});
