import { describe, expect, it } from "vitest";

import { defaultLayout, migrateLayout } from "../src/shell/layout/migrate";
import {
  clampSidebarWidth,
  DEFAULT_DECK_COLUMNS,
  DEFAULT_SECONDARY_SIDEBAR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  LAYOUT_VERSION,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
} from "../src/shell/layout/schema";

describe("layout persistence", () => {
  it("accepts the default layout", () => {
    const layout = defaultLayout();
    expect(migrateLayout(layout)).toEqual(layout);
    expect(layout.version).toBe(LAYOUT_VERSION);
    expect(layout.panels).toHaveLength(1);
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
        sidebarWidth: 320,
      },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.shell.sidebarWidth).toBe(320);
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
        sidebarWidth: 320,
        secondarySidebarOpen: true,
        secondarySidebarWidth: 340,
      },
    };

    const migrated = migrateLayout(legacy);

    expect(migrated?.version).toBe(LAYOUT_VERSION);
    expect(migrated?.shell.sidebarWidth).toBe(320);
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
    for (const field of ["sidebarWidth", "secondarySidebarWidth"] as const) {
      for (const width of [
        MIN_SIDEBAR_WIDTH - 1,
        MAX_SIDEBAR_WIDTH + 1,
        260.5,
      ]) {
        expect(
          migrateLayout({
            ...layout,
            shell: { ...layout.shell, [field]: width },
          }),
        ).toBeNull();
      }
    }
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

  it("accepts a notes panel and the library activity", () => {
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
      shell: { ...layout.shell, activity: "library" as const },
    };
    expect(migrateLayout(candidate)?.panels).toHaveLength(2);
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
});
